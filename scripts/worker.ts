import "dotenv/config";
import { z } from "zod";
import { db } from "../lib/db";
import { intake } from "../lib/intake";

const obj=z.record(z.string(),z.unknown());
const statuses:Record<string,string>={sent:"Sent",delivered:"Delivered",read:"Read",failed:"Failed",bounced:"Bounced",complained:"Complained"};
const order=["Submitting","Unconfirmed","Accepted","Sent","Delivered","Read","Failed","Bounced","Complained"];
async function status(channel:string,id:string,raw:string) {
  const next=statuses[raw];
  if(!next) return;
  const row=await db.activity.findUnique({where:{channel_externalId:{channel,externalId:id}}});
  if(!row) throw new Error("Delivery record has not arrived");
  await db.activity.updateMany({where:{id:row.id,status:{in:order.slice(0,order.indexOf(next))}},data:{status:next}});
}
const meta=z.object({entry:z.array(z.object({changes:z.array(z.object({value:z.object({
  metadata:z.object({phone_number_id:z.string()}).optional(),
  contacts:z.array(z.object({profile:z.object({name:z.string()})})).optional(),
  messages:z.array(z.object({id:z.string(),from:z.string(),timestamp:z.coerce.number(),type:z.string(),text:z.object({body:z.string()}).optional(),context:z.object({id:z.string()}).optional()}).passthrough()).optional(),
  statuses:z.array(z.object({id:z.string(),status:z.string()})).optional()
})}))}))});
const addresses=z.array(z.string()).default([]);
const incoming=z.object({from:z.string(),to:addresses,subject:z.string().default(""),text:z.string().nullish(),html:z.string().nullish(),headers:z.record(z.string(),z.string()).nullish(),message_id:z.string().optional(),attachments:z.array(z.unknown()).optional()});
async function processEvent(provider:string,payload:unknown) {
  const mock=provider.startsWith("mock-");
  if(provider.endsWith("meta")) {
    for(const entry of meta.parse(payload).entry) for(const change of entry.changes) {
      const value=change.value;
      if(!mock && value.metadata?.phone_number_id!==process.env.META_PHONE_ID) continue;
      for(const message of value.messages??[]) {
        const threadKey=message.from;
        const linked=message.context?.id?await db.activity.findUnique({where:{channel_externalId:{channel:"WhatsApp",externalId:message.context.id}}}):null;
        const media=["image","video"].includes(message.type);
        const mediaInfo=media?z.object({id:z.string(),caption:z.string().optional()}).safeParse(message[message.type]):null;
        const externalId=(mock?"mock:":"")+message.id;
        const result=await intake("WhatsApp",externalId,{name:value.contacts?.[0]?.profile.name||"+"+message.from,email:"",phone:"+"+message.from},{body:message.text?.body||((mediaInfo?.success?mediaInfo.data.caption:"")||"["+message.type+" message]"),type:message.type,from:message.from,replyTo:message.context?.id||"",mediaId:mediaInfo?.success?mediaInfo.data.id:"",mediaState:media?"Pending":""},{leadId:linked?.leadId,match:true,threadKey,channel:"WhatsApp",kind:"WhatsApp message",status:mock?"Mock received":"Received",time:new Date(message.timestamp*1000)});
        if(mediaInfo?.success && !mock && result.leadId) {
          const { ingestMeta }=await import("../lib/media");
          await ingestMeta(externalId,mediaInfo.data.id);
        }
      }
      for(const item of value.statuses??[]) await status("WhatsApp",(mock?"mock:":"")+item.id,item.status);
    }
  } else {
    const event=z.object({type:z.string(),data:obj}).parse(payload);
    if(event.type!=="email.received") {
      const id=z.string().parse(event.data.email_id);
      await status("Email",id,event.type.replace("email.",""));
      return;
    }
    const id=z.string().parse(event.data.email_id);
    const email=incoming.parse(mock?event.data:await getEmail(id));
    const headers=Object.fromEntries(Object.entries(email.headers||{}).map(([k,v])=>[k.toLowerCase(),v]));
    if((headers["auto-submitted"] && headers["auto-submitted"]!=="no") || /mailer-daemon|postmaster/i.test(email.from) || /^(auto.?reply|out of office|undeliver)/i.test(email.subject)) return;
    const sender=z.email().parse((email.from.match(/<([^>]+)>/)?.[1]||email.from).trim().toLowerCase());
    const token=email.to.map(to=>to.match(/reply\+([0-9a-f-]{36})@/i)?.[1]).find(Boolean);
    const refs=[headers["in-reply-to"],...(headers.references||"").split(/\s+/)].filter(Boolean);
    const linked=await db.activity.findFirst({where:{channel:"Email",OR:[...(token?[{id:token,direction:"Outbound",meta:{path:["recipient"],equals:sender}}]:[]),...refs.map(ref=>({meta:{path:["messageId"],equals:ref}}))]},orderBy:{createdAt:"desc"}});
    const externalId=(mock?"mock:":"")+id;
    const result=await intake("Email",externalId,{name:email.from.split("<")[0].trim()||sender,email:sender,phone:""},{from:sender,to:email.to,subject:email.subject,body:(email.text||email.html?.replace(/<[^>]*>/g," ")||"[Empty email]").slice(0,30000),messageId:headers["message-id"]||email.message_id||"",attachments:email.attachments?.length||0,mediaState:email.attachments?.length?"Pending":""},{leadId:linked?.leadId,match:true,threadKey:linked?.threadKey||sender,channel:"Email",kind:"Email received",status:mock?"Mock received":"Received"});
    if(!mock && result.leadId && email.attachments?.length) await importEmailMedia(id,externalId,email.attachments.length);
  }
}
const emailMedia=z.object({data:z.array(z.object({id:z.uuid(),filename:z.string(),size:z.number().int().nonnegative(),content_type:z.string(),download_url:z.url()})),has_more:z.boolean()});
async function importEmailMedia(emailId:string,externalId:string,expected:number) {
  const activity=await db.activity.findUnique({where:{channel_externalId:{channel:"Email",externalId}}});
  if(!activity) return;
  let imported=0;
  if(process.env.CLOUDINARY_URL) {
    const response=await fetch("https://api.resend.com/emails/receiving/"+encodeURIComponent(emailId)+"/attachments",{headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY},signal:AbortSignal.timeout(12000),redirect:"error"});
    if(!response.ok) throw new Error("Resend attachment listing unavailable");
    const list=emailMedia.parse(await response.json());
    const {readMedia,saveMedia}=await import("../lib/media");
    for(const file of list.data.slice(0,4)) {
      const limit=file.content_type==="video/mp4"?10000000:4000000;
      const url=new URL(file.download_url);
      if(!["image/jpeg","image/png","image/webp","video/mp4"].includes(file.content_type) || file.size>limit || url.origin!=="https://cdn.resend.app") continue;
      const id="resend-"+activity.id+"-"+file.id;
      const existing=await db.attachment.findUnique({where:{id}});
      if(existing) {if(existing.status==="ready") imported++;continue;}
      try {
        const response=await fetch(url,{signal:AbortSignal.timeout(10000),redirect:"error"});
        const buffer=await readMedia(response,limit);
        await saveMedia({id,leadId:activity.leadId,activityId:activity.id,name:file.filename,mime:file.content_type,buffer});
        imported++;
      } catch { /* The original email remains available. */ }
    }
  }
  await db.activity.update({where:{id:activity.id},data:{meta:{...(activity.meta as Record<string,string>),mediaState:imported===expected?"Ready":imported+" of "+expected+" imported"}}});
}
async function getEmail(id:string) {
  const response=await fetch("https://api.resend.com/emails/receiving/"+encodeURIComponent(id),{headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY},signal:AbortSignal.timeout(15000)});
  if(!response.ok) throw new Error("Resend inbound fetch failed ("+response.status+")");
  return response.json();
}
async function run() {
  do {
    const job=await db.$transaction(async tx=>{
      const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "WebhookEvent" WHERE "completedAt" IS NULL AND attempts < 6 AND "nextAt" <= NOW() ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED`;
      if(!rows.length) return null;
      return tx.webhookEvent.update({where:{id:rows[0].id},data:{attempts:{increment:1},nextAt:new Date(Date.now()+120000)}});
    });
    if(!job) {
      if(process.argv.includes("--once")) return;
      await new Promise(resolve=>setTimeout(resolve,2500));
      continue;
    }
    try {
      await processEvent(job.provider,job.payload);
      await db.webhookEvent.update({where:{id:job.id},data:{completedAt:new Date(),error:null}});
    } catch {
      await db.webhookEvent.update({where:{id:job.id},data:{error:"Processing failed. Check provider configuration and payload shape.",nextAt:new Date(Date.now()+60000*2**(job.attempts-1))}});
    }
  } while(true);
}
run().catch(()=>{console.error("Worker stopped. Check the PostgreSQL connection.");process.exitCode=1;}).finally(()=>db.$disconnect());
