import { Prisma } from "@prisma/client";
import { z } from "zod";
import { currency, localDate, money, notes, short } from "./crm";
import { handoffChecklist, invoiceKinds, istDateInput } from "./client-operations";

const positiveAmount=money.refine(value=>Number(value)>0,"Enter a positive amount.");
export const dealOperations=["handoff","invoice","payment","renewal","renewalNext","renewalEnd","forecast"];

export async function updateDeal(tx:Prisma.TransactionClient, lead:{id:string;currency:string;ownerId:string|null}, user:{id:string;role:string}, op:string, form:FormData) {
  const field=(key:string)=>String(form.get(key)??"").trim();
  const record=(kind:string,body:string)=>tx.activity.create({data:{leadId:lead.id,actorId:user.id,kind,body}});
  switch(op) {
    case "handoff": {
      const ownerId=field("projectOwner")||null;
      if(user.role==="ADMIN" && ownerId) await tx.user.findFirstOrThrow({where:{id:ownerId,active:true}});
      const data={
        ...(user.role==="ADMIN"?{ownerId}:{}),
        kickoffAt:field("kickoff")?new Date(localDate(field("kickoff"))):null,
        assets:notes.parse(field("assets")),commitments:notes.parse(field("commitments")),
        checklist:z.array(z.enum(Object.keys(handoffChecklist) as [string,...string[]])).max(4).parse(form.getAll("checklist")),
      };
      await tx.projectHandoff.update({where:{leadId:lead.id},data});
      await record("Handoff","Updated delivery details and checklist");
      return;
    }
    case "invoice": {
      const id=z.uuid().parse(field("invoiceId"));
      if(await tx.invoice.findFirst({where:{id,leadId:lead.id}})) return;
      const title=short.min(1).parse(field("title"));
      const url=field("url")?z.url({protocol:/^https$/}).parse(field("url")):null;
      await tx.invoice.create({data:{id,leadId:lead.id,title,kind:z.enum(invoiceKinds).parse(field("kind")),
        amount:positiveAmount.parse(field("amount")),currency:currency.parse(field("currency")||lead.currency),
        dueAt:istDateInput(field("due")),url}});
      await record("Invoice",title);
      return;
    }
    case "payment": {
      const invoice=await tx.invoice.findFirstOrThrow({where:{id:field("invoiceId"),leadId:lead.id}});
      const existing=await tx.payment.findUnique({where:{id:field("receiptId")}});
      if(existing?.invoiceId===invoice.id) return;
      const id=z.uuid().parse(field("receiptId"));
      const amount=new Prisma.Decimal(positiveAmount.parse(field("amount")));
      const receivedAt=istDateInput(field("received"));
      if(+receivedAt>Date.now()) throw new Error("The payment receipt date cannot be in the future.");
      const total=await tx.payment.aggregate({where:{invoiceId:invoice.id},_sum:{amount:true}});
      if(amount.add(total._sum.amount??0).gt(invoice.amount)) throw new Error("Payment exceeds the outstanding invoice balance.");
      await tx.payment.create({data:{id,invoiceId:invoice.id,amount,receivedAt,reference:short.parse(field("reference"))}});
      await record("Payment",invoice.title+" · "+invoice.currency+" "+amount.toFixed(2));
      return;
    }
    case "renewal": {
      const id=z.uuid().parse(field("renewalId"));
      if(await tx.renewal.findFirst({where:{id,leadId:lead.id}})) return;
      const title=short.min(1).parse(field("title"));
      await tx.renewal.create({data:{id,leadId:lead.id,title,dueAt:istDateInput(field("due")),reminderDays:z.coerce.number().int().min(1).max(365).parse(field("reminderDays"))}});
      await record("Renewal",title+" added");
      return;
    }
    case "renewalNext":
    case "renewalEnd": {
      const renewal=await tx.renewal.findFirstOrThrow({where:{id:field("renewalId"),leadId:lead.id,endedAt:null}});
      if(op==="renewalEnd") {
        await tx.renewal.update({where:{id:renewal.id},data:{endedAt:new Date()}});
        await record("Renewal",renewal.title+" ended");
      } else {
        const dueAt=istDateInput(field("due"));
        if(+renewal.dueAt!==Number(field("previousDue"))) throw new Error("The renewal date was already updated. Refresh the page.");
        if(+dueAt<=+renewal.dueAt) throw new Error("Choose a renewal date after the current due date.");
        await tx.renewal.update({where:{id:renewal.id},data:{dueAt}});
        await record("Renewal",renewal.title+" renewed through "+field("due"));
      }
      return;
    }
    case "forecast":
      await tx.lead.update({where:{id:lead.id},data:{
        expectedCloseAt:field("closeDate")?istDateInput(field("closeDate")):null,
        winProbability:field("probability")?z.coerce.number().int().min(0).max(100).parse(field("probability")):null,
      }});
  }
}
