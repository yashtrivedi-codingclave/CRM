import { Prisma } from "@prisma/client";
import { z } from "zod";

export const handoffChecklist = {
  scope:"Confirm scope and deliverables",
  kickoff:"Schedule kickoff",
  assets:"Collect client assets",
  commitments:"Review sales commitments",
};
export const invoiceKinds = ["Advance","Milestone","Final","Other"] as const;
export const taskKinds = ["Follow-up","Meeting"] as const;
export const forecastProbability: Record<string,number> = {
  NEW:10, CONTACT_ATTEMPTED:15, CONNECTED:25, QUALIFIED:50,
  PROPOSAL_SENT:65, NEGOTIATION:80, ON_HOLD:10,
};
export const istDate = (value?:Date|null) => value
  ? new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(value)
  : "";
export const istDateInput = (value:string) => new Date(z.iso.date().parse(value)+"T00:00:00+05:30");
export const istTimeInput = (value?:Date|null) => value ? new Date(+value+19_800_000).toISOString().slice(0,16) : "";
export const renewalReminder = (dueAt:Date, days:number) => new Date(+dueAt-days*86_400_000);

export async function routeLead(tx:Prisma.TransactionClient, service:string) {
  const rules=await tx.routingRule.findMany({where:{service:{in:[service,"*"]}}});
  if(!rules.length) return null;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(120543)`;
  const employees=await tx.user.findMany({where:{active:true,role:"SALES"},select:{id:true}});
  for(const rule of [rules.find(rule=>rule.service===service),rules.find(rule=>rule.service==="*")]) {
    if(rule?.mode==="UNASSIGNED") return null;
    if(rule?.mode==="OWNER" && employees.some(user=>user.id===rule.ownerId)) return rule.ownerId;
    if(rule?.mode==="WORKLOAD" && employees.length) {
      const load=await tx.lead.groupBy({
        by:["ownerId"],where:{ownerId:{in:employees.map(user=>user.id)},archived:false,stage:{notIn:["WON","LOST"]}},_count:true,
      });
      const counts=new Map(load.map(item=>[item.ownerId,item._count]));
      employees.sort((a,b)=>(counts.get(a.id)??0)-(counts.get(b.id)??0)||a.id.localeCompare(b.id));
      return employees[0].id;
    }
  }
  return null;
}
