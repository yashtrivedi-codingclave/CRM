import { v2 as cloud } from "cloudinary";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { cap } from "./delivery";
const types:Record<string,{format:string,type:"image"|"video"}>={"image/jpeg":{format:"jpg",type:"image"},"image/png":{format:"png",type:"image"},"image/webp":{format:"webp",type:"image"},"video/mp4":{format:"mp4",type:"video"}};
export async function readMedia(response:Response,limit:number) {
  if(!response.ok || !response.body || Number(response.headers.get("content-length")||0)>limit) throw new Error("Media download exceeded its size limit or was unavailable.");
  const reader=response.body.getReader();
  const chunks:Uint8Array[]=[];
  let total=0;
  for(;;) {
    const {value,done}=await reader.read();
    if(done) return Buffer.concat(chunks,total);
    total+=value.length;
    if(total>limit) {
      await reader.cancel();
      throw new Error("Media exceeds its size limit.");
    }
    chunks.push(value);
  }
}
export async function saveMedia(input:{leadId:string,activityId?:string,uploaderId?:string,name:string,mime:string,buffer:Buffer,id?:string}) {
  const kind=types[input.mime];
  if(!kind || input.buffer.length<12 || input.buffer.length>(kind.type==="video"?10000000:4000000)) throw new Error("Use JPEG, PNG, WebP up to 4 MB or MP4 up to 10 MB.");
  const b=input.buffer;
  if(!(input.mime==="image/jpeg"?b[0]===255&&b[1]===216:input.mime==="image/png"?b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):input.mime==="image/webp"?b.toString("ascii",0,4)==="RIFF"&&b.toString("ascii",8,12)==="WEBP":b.toString("ascii",4,8)==="ftyp")) throw new Error("The file content does not match its type.");
  if(!process.env.CLOUDINARY_URL) throw new Error("Cloudinary is disconnected.");
  const id=input.id||randomUUID();
  const publicId="codivra/"+id;
  await db.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(120543)`;
    const cutoff=new Date(); cutoff.setUTCDate(1); cutoff.setUTCHours(0,0,0,0);
    const used=await tx.attachment.aggregate({where:{createdAt:{gte:cutoff}},_sum:{bytes:true}});
    if((used._sum.bytes||0)+b.length>cap("MEDIA_MONTHLY_BYTES",250000000)) throw new Error("Media upload allowance reached.");
    await tx.attachment.create({data:{id,leadId:input.leadId,activityId:input.activityId,uploaderId:input.uploaderId,publicId,name:input.name.slice(0,250),resourceType:kind.type,format:kind.format,bytes:b.length,status:"uploading"}});
  });
  try {
    await new Promise<void>((resolve,reject)=>cloud.uploader.upload_stream({public_id:publicId,type:"authenticated",resource_type:kind.type,overwrite:false,timeout:15000},(error,result)=>error||!result?reject(error):resolve()).end(b));
    await db.$transaction(async tx=>{
      await tx.attachment.update({where:{id},data:{status:"ready"}});
      if(input.uploaderId) {
        const item=await tx.activity.create({data:{leadId:input.leadId,actorId:input.uploaderId,kind:"Private attachment",body:input.name.slice(0,250),meta:{attachmentId:id}}});
        await tx.attachment.update({where:{id},data:{activityId:item.id}});
      }
    });
  } catch {
    await db.attachment.update({where:{id},data:{status:"failed"}});
    throw new Error("Cloudinary upload failed.");
  }
}
export function mediaUrl(asset:{publicId:string,resourceType:string,format:string}) {
  return cloud.utils.private_download_url(asset.publicId,asset.format,{resource_type:asset.resourceType,type:"authenticated",expires_at:Math.floor(Date.now()/1000)+45});
}
export async function removeMedia(asset:{id:string,publicId:string,resourceType:string}) {
  const result=await cloud.uploader.destroy(asset.publicId,{type:"authenticated",resource_type:asset.resourceType,invalidate:true});
  if(result.result!=="ok" && result.result!=="not found") throw new Error("Provider could not remove the asset.");
  await db.attachment.update({where:{id:asset.id},data:{status:"removed"}});
}
export async function ingestMeta(externalId:string,mediaId:string) {
  const activity=await db.activity.findUnique({where:{channel_externalId:{channel:"WhatsApp",externalId}}});
  if(!activity) return;
  const id="meta-"+activity.id;
  if(await db.attachment.findUnique({where:{id}})) return;
  const meta=activity.meta as Record<string,string>;
  try {
    if(!/^\d+$/.test(mediaId)) throw new Error();
    const headers={Authorization:"Bearer "+process.env.META_TOKEN};
    const lookup=await fetch("https://graph.facebook.com/"+process.env.META_VERSION+"/"+mediaId,{headers,signal:AbortSignal.timeout(15000)});
    if(!lookup.ok) throw new Error();
    const file=await lookup.json();
    const url=new URL(file.url);
    if(url.protocol!=="https:" || !["lookaside.fbsbx.com","lookaside.facebook.com"].includes(url.hostname) || !(file.file_size<=10000000)) throw new Error();
    const response=await fetch(url,{headers,redirect:"error",signal:AbortSignal.timeout(15000)});
    if(!response.ok) throw new Error();
    await saveMedia({id,leadId:activity.leadId,activityId:activity.id,name:"WhatsApp "+meta.type,mime:file.mime_type,buffer:await readMedia(response,10000000)});
    await db.activity.update({where:{id:activity.id},data:{meta:{...meta,mediaState:"Ready"}}});
  } catch {
    await db.activity.update({where:{id:activity.id},data:{meta:{...meta,mediaState:"Unavailable"}}});
  }
}
