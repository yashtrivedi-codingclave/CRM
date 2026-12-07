import { currentUser,scope } from "@/lib/auth";
import { db } from "@/lib/db";
import { mediaUrl,removeMedia,saveMedia } from "@/lib/media";
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,{params}:Context) {
  const user=await currentUser();
  if(!user) return new Response(null,{status:401});
  const {id}=await params;
  const asset=await db.attachment.findFirst({where:{id,status:"ready",lead:{...scope(user),...(user.role==="ADMIN"?{}:{archived:false})}}});
  if(!asset) return new Response(null,{status:404});
  const range=request.headers.get("range");
  if(range&&!/^bytes=\d*-\d*$/.test(range)) return new Response(null,{status:416});
  try {
    const upstream=await fetch(mediaUrl(asset),{headers:range?{range}:undefined,cache:"no-store",signal:AbortSignal.timeout(20000)});
    const headers=new Headers({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});
    for(const name of ["content-type","content-length","content-range","accept-ranges"]) {const value=upstream.headers.get(name);if(value)headers.set(name,value);}
    if(!upstream.ok && upstream.status!==416) return new Response(null,{status:502});
    return new Response(upstream.body,{status:upstream.status,headers});
  } catch { return new Response(null,{status:502}); }
}
export async function POST(request:Request,{params}:Context) {
  const user=await currentUser();
  if(!user || request.headers.get("origin")!==new URL(process.env.BETTER_AUTH_URL||request.url).origin) return new Response(null,{status:403});
  const {id}=await params;
  if(Number(request.headers.get("content-length")||0)>11000000) return new Response(null,{status:413});
  const form=await request.formData();
  const back=new URL("/leads/"+(String(form.get("leadId")||id)),process.env.BETTER_AUTH_URL||request.url);
  try {
    if(form.get("remove") && user.role==="ADMIN") {
      const asset=await db.attachment.findUniqueOrThrow({where:{id}});
      back.pathname="/leads/"+asset.leadId;
      await removeMedia(asset);
      await db.audit.create({data:{actorId:user.id,action:"media.removed",target:id}});
    } else {
      const lead=await db.lead.findFirst({where:{id,archived:false,...scope(user)}});
      if(!lead) return new Response(null,{status:404});
      const file=form.get("file");
      if(!(file instanceof File) || file.size>10000000) throw new Error("Select an image or MP4 within the upload limit.");
      await saveMedia({leadId:id,uploaderId:user.id,name:file.name,mime:file.type,buffer:Buffer.from(await file.arrayBuffer())});
    }
  } catch(error) {back.searchParams.set("error",error instanceof Error?error.message:"Media operation failed.");}
  return Response.redirect(back,303);
}
