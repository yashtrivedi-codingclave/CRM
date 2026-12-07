"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma, Role, Stage } from "@prisma/client";
import { randomBytes, createHash, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { staff, scope } from "@/lib/auth";
import { contact,contactInput,currency,localDate,money,notes,phone,short,sources } from "@/lib/crm";
import { sendReply, sendInvite } from "@/lib/delivery";
import { proposalTransitions, savedLeadFilters } from "@/lib/sales-workflow";
import { routeLead, taskKinds } from "@/lib/client-operations";
import { dealOperations, updateDeal } from "@/lib/deal-actions";

const get = (form:FormData,key:string) => String(form.get(key)??"").trim();

export async function mutate(form:FormData) {
  const user=await staff();
  const field=(key:string)=>get(form,key);
  const op=field("op"), id=field("id");
  const admin=user.role==="ADMIN";
  let target=id ? "/leads/"+id : op==="create"?"/leads?new=1":"/leads";
  try {
    if (op==="send") {
      await sendReply(user,id,field("channel"),field("subject"),field("body"),field("requestId"));
    } else await db.$transaction(async tx=>{
      if (!await tx.user.findFirst({where:{id:user.id,active:true}})) throw new Error("Your account is inactive.");
      const audit=(action:string,target:string,detail:Prisma.InputJsonObject={})=>tx.audit.create({data:{actorId:user.id,action,target,detail}});
      const activity=(kind:string,body:string,extra:Prisma.ActivityUncheckedCreateWithoutLeadInput={kind,body})=>tx.activity.create({data:{...extra,kind,body,leadId:id,actorId:user.id}});
      const owner=async (value:string)=>value ? (await tx.user.findFirstOrThrow({where:{id:value,active:true}})).id : null;
      async function assign(lead:{id:string;ownerId:string|null}, assignee:{id:string;name:string}|null) {
        const ownerId=assignee?.id??null;
        if(ownerId===lead.ownerId) return;
        await tx.lead.update({where:{id:lead.id},data:{ownerId}});
        await tx.task.updateMany({where:{leadId:lead.id,completedAt:null},data:{ownerId}});
        await tx.activity.create({data:{leadId:lead.id,actorId:user.id,kind:"Assignment",body:assignee?"Assigned to "+assignee.name:"Moved to Unassigned",meta:{from:lead.ownerId,to:ownerId}}});
        await audit("assign",lead.id,{from:lead.ownerId,to:ownerId});
      }
      if(op==="saveView" || op==="removeView") {
        if(op==="removeView") {
          await tx.savedLeadView.deleteMany({where:{id:field("viewId"),userId:user.id}});
          return;
        }
        const name=short.min(1).max(60).parse(field("name"));
        const filters=savedLeadFilters(Object.fromEntries(form),admin);
        const view=await tx.savedLeadView.upsert({where:{userId_name:{userId:user.id,name}},create:{userId:user.id,name,filters},update:{filters}});
        target="/leads?view="+view.id;
        return;
      }
      if(op==="bulkAssign") {
        if(!admin) throw new Error("Admin access required.");
        const ids=[...new Set(z.array(short.min(1)).min(1,"Select at least one lead.").max(25).parse(form.getAll("leadIds")))].sort();
        const assignee=await tx.user.findFirstOrThrow({where:{id:field("owner"),active:true},select:{id:true,name:true}});
        await tx.$queryRaw`SELECT id FROM "Lead" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
        const leads=await tx.lead.findMany({where:{id:{in:ids},archived:false},select:{id:true,ownerId:true}});
        if(leads.length!==ids.length) throw new Error("Some selected leads are unavailable. Refresh the list.");
        for(const lead of leads) await assign(lead,assignee);
        target="/leads?assigned="+leads.length;
        return;
      }
      if (op==="create") {
        const input=contactInput.parse({name:field("name"),phone:field("phone"),email:field("email")});
        const {person}=await contact(tx,input);
        if (!person) throw new Error("Phone and email match different contacts. Ask Admin to merge them.");
        const body=notes.parse(field("body"));
        const service=short.parse(field("service"));
        const ownerId=admin?(field("owner")==="auto"?await routeLead(tx,service):await owner(field("owner"))):user.id;
        const lead=await tx.lead.create({data:{contactId:person.id,title:short.min(1).parse(field("title")),company:short.parse(field("company")),source:z.enum(sources as [string,...string[]]).parse(field("source")),serviceName:service,ownerId,activities:{create:{kind:"Enquiry",body,actorId:user.id}}}});
        target="/leads/"+lead.id;
        await audit("lead.created",lead.id);
        return;
      }
      if(op==="calendarKey" || op==="calendarRevoke") {
        target="/follow-ups?calendar=1";
        await tx.user.update({where:{id:user.id},data:{calendarKey:op==="calendarKey"?randomBytes(24).toString("base64url"):null}});
        return;
      }
      if(op==="routingRule") {
        target="/settings#routing";
        if(!admin) throw new Error("Admin access required.");
        const service=short.min(1).parse(field("service"));
        if(service!=="*") await tx.service.findUniqueOrThrow({where:{name:service}});
        const mode=z.enum(["DISABLED","OWNER","WORKLOAD","UNASSIGNED"]).parse(field("mode"));
        if(mode==="DISABLED") await tx.routingRule.deleteMany({where:{service}});
        else {
          const assignee=mode==="OWNER"?await tx.user.findFirstOrThrow({where:{id:field("owner"),role:"SALES",active:true}}):null;
          const settings={mode,ownerId:assignee?.id??null};
          await tx.routingRule.upsert({where:{service},create:{service,...settings},update:settings});
        }
        await audit("routingRule",service,{mode});
        return;
      }
      if (["invite","deactivate","revoke","service","resolve","merge","retry"].includes(op)) {
        target="/settings";
        if (!admin) throw new Error("Admin access required.");
        if (op==="service") await tx.service.create({data:{name:short.min(1).parse(field("name"))}});
        if (op==="deactivate" || op==="revoke") {
          const staffId=field("staffId");
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(120541)`;
          const member=await tx.user.findUniqueOrThrow({where:{id:staffId}});
          if (op==="deactivate") {
            if (member.role==="ADMIN" && member.active && await tx.user.count({where:{role:"ADMIN",active:true}})<=1) throw new Error("Keep at least one active Admin.");
            await tx.user.update({where:{id:staffId},data:{active:false}});
          }
          await tx.session.deleteMany({where:{userId:staffId}});
        }
        if (op==="invite") {
          const token=randomBytes(32).toString("base64url");
          const email=z.email().parse(field("email")).toLowerCase();
          await tx.invite.create({data:{hash:createHash("sha256").update(token).digest("hex"),email,role:z.enum(Role).parse(field("role")),expiresAt:new Date(Date.now()+86400000)}});
          target="/settings?invite="+token+"&recipient="+encodeURIComponent(email);
        }
        if (op==="resolve") {
          const capture=await tx.capture.findUniqueOrThrow({where:{id:field("capture")}});
          const leadId=field("lead");
          if (capture.leadId || (capture.candidates.length>0 && !capture.candidates.includes(leadId))) throw new Error("Select a suggested lead.");
          await tx.lead.findFirstOrThrow({where:{id:leadId,archived:false}});
          const payload=capture.payload as Record<string,string>;
          const resolved=await tx.capture.updateMany({where:{id:capture.id,leadId:null},data:{leadId}});
          if(!resolved.count) throw new Error("Another Admin already resolved this enquiry.");
          await tx.activity.create({data:{leadId,kind:payload.kind||"Enquiry",body:payload.body||payload.message||"",channel:capture.provider,externalId:capture.externalId,direction:"Inbound",status:payload.status||"Received",threadKey:payload.threadKey,createdAt:payload.occurredAt?new Date(payload.occurredAt):capture.receivedAt,meta:payload}});
        }
        if (op==="merge") {
          const from=field("from"), to=field("to");
          if (!from || !to || from===to) throw new Error("Choose two different contacts.");
          await tx.contact.findUniqueOrThrow({where:{id:to}});
          await tx.identity.updateMany({where:{contactId:from},data:{contactId:to}});
          await tx.lead.updateMany({where:{contactId:from},data:{contactId:to}});
          await tx.contact.delete({where:{id:from}});
        }
        if (op==="retry") await tx.webhookEvent.update({where:{id:field("event"),completedAt:null},data:{attempts:0,nextAt:new Date(),error:null}});
        await audit(op,field("staffId")||field("capture")||field("from")||field("event")||"workspace");
        return;
      }

      // Serialize mutations with reassignment, then recheck ownership inside the transaction.
      await tx.$executeRaw`SELECT id FROM "Lead" WHERE id=${id} FOR UPDATE`;
      const accessible=op==="handoff"&&!admin?{OR:[{ownerId:user.id},{handoff:{ownerId:user.id}}]}:scope(user);
      const lead=await tx.lead.findFirst({where:{id,...accessible}});
      if (!lead || (lead.archived && op!=="archive")) throw new Error("Lead unavailable.");
      if(dealOperations.includes(op)) {
        if(op==="handoff"&&field("return")==="projects") target="/projects?lead="+id;
        await updateDeal(tx,lead,user,op,form);
        await audit(op,id);
      } else if (op==="assign" && admin) {
        const ownerId=await owner(field("owner"));
        await assign(lead,ownerId?await tx.user.findUniqueOrThrow({where:{id:ownerId}}):null);
        return;
      } else if(op==="stage") {
        const stage=z.enum(Stage).parse(field("stage"));
        if (stage===lead.stage) return;
        const lossReason=stage==="LOST"?notes.min(1).parse(field("reason")):null;
        const value=stage==="WON"?money.parse(field("value")):null;
        if (stage==="WON" && !value) throw new Error("Enter the final deal value.");
        await tx.lead.update({where:{id},data:{stage,lossReason,value,currency:currency.parse(field("currency")||lead.currency)}});
        if(stage==="WON") {
          const lastCall=await tx.call.findFirst({where:{leadId:id},orderBy:{occurredAt:"desc"},select:{details:true}});
          const promises=lastCall?.details as {ourPromise?:string;ourDue?:string;theirPromise?:string;theirDue?:string}|undefined;
          const commitments=[promises?.ourPromise&&"Codivra: "+promises.ourPromise+(promises.ourDue?" · "+promises.ourDue:""),
            promises?.theirPromise&&"Client: "+promises.theirPromise+(promises.theirDue?" · "+promises.theirDue:"")].filter(Boolean).join("\n");
          await tx.projectHandoff.upsert({where:{leadId:id},create:{leadId:id,ownerId:lead.ownerId,commitments},update:{}});
        }
        await activity("Stage",lead.stage+" → "+stage+(lossReason?" · "+lossReason:""),{kind:"Stage",body:"",meta:{from:lead.stage,to:stage}});
        await audit(op,id,{from:lead.stage,to:stage});
      } else if (op==="edit") {
        const details=Object.fromEntries(["designation","location","language","channel","whatsapp","website","goals","requirements","integrations","launch","decisionMaker","priority","tags","nextAction"].map(key=>[key,notes.parse(field(key))]));
        details.whatsapp=phone(details.whatsapp);
        details.emailPreference=z.enum(["Unknown","Opted in","Opted out"]).parse(field("emailPreference"));
        details.whatsappPreference=z.enum(["Unknown","Opted in","Opted out"]).parse(field("whatsappPreference"));
        const dnc=field("dnc")==="on";
        const previous=lead.details as Record<string,string>;
        if(dnc!==lead.doNotContact || details.emailPreference!==(previous.emailPreference||"Unknown") || details.whatsappPreference!==(previous.whatsappPreference||"Unknown")) {
          await activity("Contact preferences","Email: "+details.emailPreference+" · WhatsApp: "+details.whatsappPreference+" · Do not contact: "+(dnc?"Enabled":"Disabled"));
        }
        await tx.lead.update({where:{id},data:{title:short.min(1).parse(field("title")),company:short.parse(field("company")),serviceName:short.parse(field("service")),details,budget:money.parse(field("budget"))||null,currency:currency.parse(field("currency")),doNotContact:dnc}});
        await audit(op,id,{doNotContact:field("dnc")==="on"});
      } else if(op==="archive" && admin) {
        await tx.lead.update({where:{id},data:{archived:!lead.archived}});
        await activity("Archive",lead.archived?"Restored lead":"Archived lead");
        await audit(op,id,{archived:!lead.archived});
      } else if(op==="note" || op==="manual" || op==="flag") {
        const body=notes.min(1).parse(field("body"));
        const channel=op==="manual"?z.enum(["WhatsApp","Email","Phone","Other"]).parse(field("channel")):undefined;
        const kind=op==="note"?"Internal note":op==="flag"?"Admin review requested":"Manual interaction";
        const revision=field("revision");
        if(revision) await tx.activity.findFirstOrThrow({where:{id:revision,leadId:id,kind:"Internal note",...(admin?{}:{actorId:user.id})}});
        const direction=channel&&field("direction")?z.enum(["Outbound","Inbound"]).parse(field("direction")):undefined;
        await activity(kind,body,{kind,body,channel,direction,status:channel?"Manually logged":undefined,createdAt:field("time")?localDate(field("time")):undefined,meta:revision?{revisionOf:revision}:{}});
        await audit(op,id,revision?{revision}:{});
      } else if(op==="proposal") {
        const url=z.url({protocol:/^https$/}).parse(field("url"));
        const name=short.min(1).parse(field("name"));
        const amount=money.parse(field("amount"));
        const code=currency.parse(field("currency")||lead.currency);
        const content=notes.parse(field("body"));
        const version=1+await tx.activity.count({where:{leadId:id,kind:"Proposal link"}});
        const entry=await activity("Proposal link",name,{kind:"Proposal link",body:name,status:"Draft",meta:{url,version,amount,currency:code,content}});
        await audit(op,entry.id);
        target+="#proposals";
      } else if(op==="proposalStatus") {
        const entry=await tx.activity.findFirstOrThrow({where:{id:field("proposalId"),leadId:id,kind:"Proposal link"}});
        const from=entry.status||"Draft", status=field("status");
        if(!proposalTransitions[from]?.includes(status)) throw new Error("This proposal status has changed. Refresh and try again.");
        const meta=entry.meta as Prisma.InputJsonObject;
        await tx.activity.update({where:{id:entry.id},data:{status,meta:{...meta,...(status==="Sent"?{sentAt:new Date().toISOString()}:{decidedAt:new Date().toISOString()})}}});
        await activity("Proposal status",entry.body+" · "+status);
        await audit(op,entry.id,{from,to:status});
        target+="#proposals";
      } else if(op==="read") {
        await tx.activity.updateMany({where:{leadId:id,direction:"Inbound",readAt:null},data:{readAt:new Date()}});
      } else if(op==="task" || op==="call") {
        let originId=field("origin")||undefined;
        if (originId) await tx.activity.findFirstOrThrow({where:{id:originId,leadId:id}});
        if (op==="call") {
          const direction=z.enum(["Inbound","Outbound"]).parse(field("direction"));
          const outcome=z.enum(["Connected","No answer","Missed","Busy","Wrong number","Callback requested","Failed"]).parse(field("outcome"));
          const details=Object.fromEntries(["participants","requirements","budget","quote","currency","deadline","objections","decision","ourPromise","ourDue","theirPromise","theirDue","nextAction"].map(key=>[key,notes.parse(field(key))]));
          if(details.budget) money.parse(details.budget);
          if(details.quote) money.parse(details.quote);
          currency.parse(details.currency);
          if(outcome==="Missed" && !field("due")) throw new Error("Set a callback deadline for a missed call.");
          const body=notes.min(1).parse(field("body"));
          const occurredAt=localDate(field("time"));
          const call=await tx.call.create({data:{leadId:id,actorId:user.id,direction,outcome,number:phone(field("number"))||null,details,notes:body,occurredAt,duration:field("duration")?z.coerce.number().int().min(0).max(86400).parse(field("duration")):null}});
          originId=(await activity("Call · "+outcome,body,{kind:"Call",body,channel:"Phone",direction,status:outcome,createdAt:occurredAt,meta:{...details,callId:call.id,number:call.number,duration:call.duration}})).id;
        }
        if(op==="task" || field("due")) {
          const title=short.min(1).parse(field("task") || (op==="call"?"Callback":""));
          await tx.task.create({data:{leadId:id,ownerId:lead.ownerId,title,dueAt:localDate(field("due")),notes:notes.parse(field("taskNotes")),priority:z.enum(["Normal","High","Low"]).parse(field("priority")||"Normal"),kind:z.enum(taskKinds).parse(field("taskKind")||"Follow-up"),originId}});
          await activity("Follow-up created",title);
        }
      } else if(op==="complete" || op==="reschedule") {
        const task=await tx.task.findFirstOrThrow({where:{id:field("taskId"),leadId:id,completedAt:null}});
        await tx.task.update({where:{id:task.id},data:op==="complete"?{completedAt:new Date()}:{dueAt:localDate(field("due"))}});
        await activity(op==="complete"?"Follow-up completed":"Follow-up rescheduled",task.title);
        target=field("return") === "tasks"?"/follow-ups":target;
      } else throw new Error("Action unavailable.");
      await tx.lead.update({where:{id},data:{updatedAt:new Date()}});
    });
    if (op==="invite" && process.env.RESEND_MODE==="live") {
      const invite=new URL(target,"http://localhost").searchParams;
      await sendInvite(invite.get("recipient")!,invite.get("invite")!);
    }
  } catch(error) {
    const issue=error instanceof z.ZodError ? error.issues.map(i=>i.path.join(".")+" "+i.message).join("; ") : error instanceof Prisma.PrismaClientKnownRequestError ? "The change could not be saved. Check the selected record and try again." : error instanceof Error?error.message:"Could not save.";
    const [path,anchor]=target.split("#");
    redirect(path+(path.includes("?")?"&":"?")+"error="+encodeURIComponent(issue)+(anchor?"#"+anchor:""));
  }
  revalidatePath("/", "layout");
  redirect(target);
}

export async function acceptInvite(form:FormData) {
  const token=get(form,"token");
  try {
    const hash=createHash("sha256").update(token).digest("hex");
    const name=short.min(1).parse(get(form,"name"));
    const password=await hashPassword(z.string().min(12).max(128).parse(get(form,"password")));
    await db.$transaction(async tx=>{
      const invite=await tx.invite.findUniqueOrThrow({where:{hash}});
      const used=await tx.invite.updateMany({where:{hash,usedAt:null,expiresAt:{gt:new Date()}},data:{usedAt:new Date()}});
      if(!used.count) throw new Error("Invitation expired.");
      const id=randomUUID();
      await tx.user.create({data:{id,name,email:invite.email,emailVerified:true,role:invite.role,accounts:{create:{id:randomUUID(),accountId:id,providerId:"credential",password}}}});
    });
  } catch { redirect("/sign-in?token="+encodeURIComponent(token)+"&error=Invitation+could+not+be+accepted."); }
  redirect("/sign-in?accepted=1");
}
