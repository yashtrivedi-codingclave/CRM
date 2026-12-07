import { createHash,timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "./db";
import { contact,contactInput,notes,short } from "./crm";
import { routeLead } from "./client-operations";

export const websiteInput=contactInput.extend({submissionId:short.min(1),formName:short.min(1),company:short.optional(),serviceInterest:short.optional(),message:notes.min(1),landingPage:short.optional(),referrer:short.optional(),utmSource:short.optional(),utmMedium:short.optional(),utmCampaign:short.optional(),submittedAt:z.iso.datetime({offset:true}).optional()});
export const digest=(body:string)=>createHash("sha256").update(body).digest("hex");
export const equal=(a:string,b:string)=>timingSafeEqual(Buffer.from(digest(a)),Buffer.from(digest(b)));

export async function intake(provider:string,externalId:string,input:z.infer<typeof contactInput>,payload:Prisma.InputJsonObject, options:{match?:boolean,leadId?:string,threadKey?:string,channel?:string,kind?:string,status?:string,time?:Date}={}) {
  return db.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${provider+":"+externalId}))`;
    const previous=await tx.capture.findUnique({where:{provider_externalId:{provider,externalId}}});
    if(previous) return {id:previous.id,leadId:previous.leadId,duplicate:true};
    if(provider==="Website") {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(120542)`;
      if(await tx.capture.count({where:{provider,receivedAt:{gte:new Date(Date.now()-60000)}}})>=60) throw new Error("Intake rate limit");
    }
    const {person,conflict}=await contact(tx,input);
    const known=options.leadId ? await tx.lead.findFirst({where:{id:options.leadId,archived:false}}) : null;
    const candidates=known?[known]:await tx.lead.findMany({where:{archived:false,stage:{notIn:["WON","LOST"]},contactId:{in:person&&options.match?[person.id]:conflict}},select:{id:true}});
    let leadId=known?.id || (person && candidates.length===1?candidates[0].id:null);
    if (!leadId && person && candidates.length===0) {
      const wanted=String(payload.serviceInterest||"Other");
      const service=await tx.service.findUnique({where:{name:wanted}});
      const serviceName=service?.name||"Other";
      const ownerId=await routeLead(tx,serviceName);
      const lead=await tx.lead.create({data:{contactId:person.id,title:String(payload.subject||payload.serviceInterest||provider+" enquiry").slice(0,250),company:String(payload.company||""),serviceName,source:provider,ownerId}});
      leadId=lead.id;
      if(ownerId) await tx.activity.create({data:{leadId,kind:"Assignment",body:"Assigned by intake routing",meta:{from:null,to:ownerId}}});
    }
    const body=String(payload.body||payload.message||"");
    const kind=options.kind||"Enquiry", status=options.status||"Received";
    const event=await tx.capture.create({data:{leadId,provider,externalId,payload:{...payload,body,kind,status,threadKey:options.threadKey||"",...(options.time?{occurredAt:options.time.toISOString()}: {})},candidates:leadId?[]:candidates.map(x=>x.id)}});
    if(leadId) {
      await tx.activity.create({data:{leadId,kind,body,channel:options.channel||provider,externalId,direction:"Inbound",status,threadKey:options.threadKey,meta:payload,createdAt:options.time}});
      await tx.lead.update({where:{id:leadId},data:{updatedAt:new Date()}});
    }
    return {id:event.id,leadId,duplicate:false};
  });
}
