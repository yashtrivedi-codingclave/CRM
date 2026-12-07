import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "./db";
import { notes, phone, short } from "./crm";

export const mode=(channel:string)=> {
  const env=channel==="WhatsApp"?process.env.META_MODE:process.env.RESEND_MODE;
  return env==="live"||env==="mock"?env:"manual";
};
export const cap=(name:string,fallback:number)=> {
  const value=Number(process.env[name]??fallback);
  return Number.isSafeInteger(value)&&value>=0?value:0;
};
export function metaPeriod(now=new Date()) {
  const parts=new Intl.DateTimeFormat("en",{timeZone:process.env.META_BILLING_TIMEZONE||"Asia/Kolkata",year:"numeric",month:"2-digit"}).formatToParts(now);
  return parts.find(p=>p.type==="year")!.value+"-"+parts.find(p=>p.type==="month")!.value;
}
export const metaCap=()=>Math.min(1000,cap("META_FREE_MONTHLY_CAP",0));
async function reserve(tx:Prisma.TransactionClient,id:string,channel:string) {
  const now=new Date();
  const month=channel==="WhatsApp"?metaPeriod(now):now.toISOString().slice(0,7);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${channel}))`;
  if(await tx.delivery.findUnique({where:{id}})) throw new Error("This request was already recorded. Check the timeline before sending again.");
  const dayStart=new Date(now.toISOString().slice(0,10)+"T00:00:00Z");
  const monthStart=new Date(month+"-01T00:00:00Z");
  const received=channel==="Email"?await tx.webhookEvent.count({where:{provider:"resend",createdAt:{gte:monthStart},payload:{path:["type"],equals:"email.received"}}}):0;
  const receivedToday=channel==="Email"?await tx.webhookEvent.count({where:{provider:"resend",createdAt:{gte:dayStart},payload:{path:["type"],equals:"email.received"}}}):0;
  const monthly=received+await tx.delivery.count({where:{channel,period:month}});
  const daily=channel==="Email"?receivedToday+await tx.delivery.count({where:{channel,createdAt:{gte:dayStart}}}):0;
  if(monthly>=(channel==="Email"?Math.min(3000,cap("EMAIL_MONTHLY_CAP",1500)):metaCap()) || (channel==="Email" && daily>=Math.min(100,cap("EMAIL_DAILY_CAP",50)))) throw new Error("The configured free allowance has been reached.");
  await tx.delivery.create({data:{id,channel,period:month,status:"Reserved"}});
}
export async function sendInvite(email:string,token:string) {
  if(!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM || !process.env.BETTER_AUTH_URL) throw new Error("Resend setup is incomplete. Share the private link directly.");
  const id="invite:"+token;
  await db.$transaction(tx=>reserve(tx,id,"Email"));
  const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":id},body:JSON.stringify({from:process.env.EMAIL_FROM,to:[email],subject:"Your Codivra CRM invitation",text:"Accept your invitation within 24 hours: "+new URL("/sign-in?token="+token,process.env.BETTER_AUTH_URL)}),signal:AbortSignal.timeout(12000)});
  await db.delivery.update({where:{id},data:{status:response.ok?"Accepted":"Failed"}});
  if(!response.ok) throw new Error("Resend did not accept the invitation. Share the private link directly.");
}
export async function sendReply(user:{id:string,role:string},leadId:string,channel:string,subject:string,body:string,requestId:string) {
  z.enum(["Email","WhatsApp"]).parse(channel);
  notes.min(1).parse(body);
  short.parse(subject);
  z.uuid().parse(requestId);
  const state=mode(channel);
  if(state==="manual") throw new Error("This channel is in Manual mode. Open the customer app and log the interaction.");
  const whatsapp=channel==="WhatsApp";
  const {entry,recipient,replyHeader}=await db.$transaction(async tx=>{
    await tx.$executeRaw`SELECT id FROM "Lead" WHERE id=${leadId} FOR UPDATE`;
    const lead=await tx.lead.findFirst({where:{id:leadId,archived:false,...(user.role==="ADMIN"?{}:{ownerId:user.id})},include:{contact:true}});
    if(!lead || lead.doNotContact) throw new Error("This lead is unavailable or marked do not contact.");
    const details=lead.details as Record<string,string>;
    if(details[whatsapp?"whatsappPreference":"emailPreference"]==="Opted out") throw new Error("The customer has opted out of this channel.");
    const recipient=whatsapp?phone(details.whatsapp||lead.contact.phone||"").slice(1):lead.contact.email;
    if(!recipient) throw new Error("Add a customer address before sending.");
    const previous=await tx.activity.findFirst({where:{leadId,channel,direction:"Inbound",status:state==="mock"?"Mock received":"Received",...(whatsapp?{threadKey:recipient,createdAt:{lte:new Date()}}:{})},orderBy:{createdAt:"desc"}});
    if(whatsapp && (!previous || Date.now()-previous.createdAt.getTime()>=86340000)) throw new Error("A customer message from this number must open a service window with at least one minute remaining.");
    const duplicate=await tx.activity.findFirst({where:{leadId,channel,direction:"Outbound",body,status:{in:["Submitting","Unconfirmed"]},createdAt:{gte:new Date(Date.now()-86400000)}}});
    if(duplicate) throw new Error("An identical reply is awaiting confirmation. Check the provider before sending again.");
    if(state==="live") {
      if(whatsapp && (!process.env.META_TOKEN || !process.env.META_PHONE_ID || !process.env.META_VERSION || !metaCap() || !process.env.META_BILLING_TIMEZONE || process.env.META_FREE_ONLY_CONFIRMED!=="true")) throw new Error("Confirm the account has no payment method and configure its billing timezone and free allowance.");
      if(!whatsapp && (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM || !process.env.EMAIL_REPLY_DOMAIN)) throw new Error("Complete Resend setup before sending.");
      await reserve(tx,requestId,channel);
    }
    const replyHeader=(previous?.meta as Record<string,string>|undefined)?.messageId;
    const entry=await tx.activity.create({data:{id:requestId,leadId,actorId:user.id,channel,kind:channel+" reply",direction:"Outbound",status:state==="mock"?"Mock sent":"Submitting",body,threadKey:previous?.threadKey,meta:{subject,recipient}}});
    return {entry,recipient,replyHeader};
  });
  if(state==="mock") return;
  let status="Unconfirmed",externalId:string|undefined;
  try {
    const url=whatsapp
      ? "https://graph.facebook.com/"+process.env.META_VERSION+"/"+process.env.META_PHONE_ID+"/messages"
      : "https://api.resend.com/emails";
    const data=whatsapp ? {messaging_product:"whatsapp",to:recipient,type:"text",text:{body}}
      : {from:process.env.EMAIL_FROM,to:[recipient],subject:subject||"Codivra Solutions",text:body,reply_to:"reply+"+entry.id+"@"+process.env.EMAIL_REPLY_DOMAIN,headers:replyHeader?{"In-Reply-To":replyHeader,References:replyHeader}:undefined};
    const response=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+(whatsapp?process.env.META_TOKEN:process.env.RESEND_API_KEY),"Content-Type":"application/json",...(whatsapp?{}:{"Idempotency-Key":entry.id})},body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});
    if (response.ok) {
      const result=await response.json();
      externalId=whatsapp?result.messages?.[0]?.id:result.id;
      if(externalId) status="Accepted";
    } else if(response.status<500) status="Failed";
  } catch { /* Keep the recorded send attempt for reconciliation. */ }
  await db.$transaction([
    db.activity.update({where:{id:entry.id},data:{status,externalId}}),
    db.delivery.update({where:{id:entry.id},data:{status}}),
  ]);
  if(status!=="Accepted") throw new Error(status==="Failed"?"Provider rejected the reply. The text remains on the timeline.":"Delivery is unconfirmed. Check the provider before sending again.");
}
