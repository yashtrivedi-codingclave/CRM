import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Prisma, type ProjectHandoff } from "@prisma/client";
import { db } from "@/lib/db";
import { date } from "@/lib/crm";
import { forecastProbability, handoffChecklist, invoiceKinds, istDate, istTimeInput, renewalReminder } from "@/lib/client-operations";
import { Area, Badge, Disclosure, Empty, Field, Form, Select } from "./ui";

export function HandoffForm({handoff,owners,projectPage=false}:{handoff:ProjectHandoff;owners?:[string,string][];projectPage?:boolean}) {
  const items=Object.entries(handoffChecklist);
  return <Form op="handoff" id={handoff.leadId}>
    {projectPage&&<input type="hidden" name="return" value="projects"/>}
    <div className="fields">
      {owners&&<Select name="projectOwner" title="Project owner" values={owners} empty="Unassigned" value={handoff.ownerId??""}/>}
      <Field name="kickoff" title="Kickoff (IST)" type="datetime-local" value={istTimeInput(handoff.kickoffAt)}/>
    </div>
    <Area name="assets" title="Client assets needed" value={handoff.assets}/>
    <Area name="commitments" title="Pending commitments" value={handoff.commitments}/>
    <fieldset className="stack"><legend>Onboarding checklist · {items.filter(([key])=>handoff.checklist.includes(key)).length}/{items.length}</legend>
      {items.map(([key,title])=><label className="check" key={key}><input type="checkbox" name="checklist" value={key} defaultChecked={handoff.checklist.includes(key)}/>{title}</label>)}
    </fieldset>
    <div><button className="primary">Save handoff</button></div>
  </Form>;
}

export async function DealOperations({lead,owners}:{lead:{
  id:string;stage:string;currency:string;archived:boolean;expectedCloseAt:Date|null;winProbability:number|null;
};owners?:[string,string][]}) {
  const [handoff,invoices,renewals]=await Promise.all([
    db.projectHandoff.findUnique({where:{leadId:lead.id},include:{owner:{select:{name:true}}}}),
    db.invoice.findMany({where:{leadId:lead.id},include:{payments:{orderBy:{receivedAt:"desc"}}},orderBy:{dueAt:"asc"}}),
    db.renewal.findMany({where:{leadId:lead.id},orderBy:[{endedAt:{sort:"asc",nulls:"first"}},{dueAt:"asc"}]}),
  ]);
  const now=new Date();
  const open=!lead.archived && !["WON","LOST"].includes(lead.stage);
  const balances=new Map<string,{paid:Prisma.Decimal;outstanding:Prisma.Decimal}>();
  for(const invoice of invoices) {
    const paid=invoice.payments.reduce((sum,payment)=>sum.add(payment.amount),new Prisma.Decimal(0));
    const totals=balances.get(invoice.currency)??{paid:new Prisma.Decimal(0),outstanding:new Prisma.Decimal(0)};
    balances.set(invoice.currency,{paid:totals.paid.add(paid),outstanding:totals.outstanding.add(invoice.amount.minus(paid))});
  }
  return <>
    {open&&<Disclosure title="Revenue forecast"><Form op="forecast" id={lead.id}>
      <div className="fields"><Field name="closeDate" title="Expected close date" type="date" value={istDate(lead.expectedCloseAt)}/>
        <Field name="probability" title="Win probability (%)" type="number" value={lead.winProbability?.toString()}/></div>
      <p className="muted">Blank probability uses {forecastProbability[lead.stage]??0}% for this stage. Set an estimated budget in Edit opportunity.</p>
      <div><button className="secondary">Save forecast</button></div>
    </Form></Disclosure>}
    {handoff&&<Disclosure title="Project handoff">
      <p className="muted section-gap">Project owner · {handoff.owner?.name??"Unassigned"} {handoff.kickoffAt&&" · "+date(handoff.kickoffAt)}</p>
      {!lead.archived?<HandoffForm handoff={handoff} owners={owners}/>:<p className="pre">{[handoff.assets,handoff.commitments].filter(Boolean).join("\n")}</p>}
    </Disclosure>}
    <Disclosure title="Invoices and payments" open={invoices.length>0}><div className="stack">
      {[...balances].map(([code,totals])=><p className="muted" key={code}>{code} {totals.paid.toFixed(2)} received · {totals.outstanding.toFixed(2)} outstanding</p>)}
      {!lead.archived&&<Form op="invoice" id={lead.id}>
        <input type="hidden" name="invoiceId" value={randomUUID()}/>
        <div className="fields"><Field name="title" title="Invoice or milestone name" required/><Select name="kind" title="Payment type" values={[...invoiceKinds]}/>
          <Field name="amount" title="Invoice amount" required/><Field name="currency" title="Currency" value={lead.currency} required/>
          <Field name="due" title="Invoice due date" type="date" required/><Field name="url" title="Private invoice link (HTTPS)" type="url"/></div>
        <div><button className="secondary">Add invoice</button></div>
      </Form>}
      {invoices.map(invoice=>{
        const paid=invoice.payments.reduce((sum,payment)=>sum.add(payment.amount),new Prisma.Decimal(0));
        const balance=invoice.amount.minus(paid);
        const overdue=balance.gt(0)&&istDate(invoice.dueAt)<istDate(now);
        return <article className="item" key={invoice.id}>
          <div className="row between"><strong>{invoice.title}</strong><Badge value={balance.isZero()?"Paid":overdue?"Overdue":paid.gt(0)?"Part paid":"Outstanding"}/></div>
          <small>{invoice.kind} · Due {istDate(invoice.dueAt)} · {invoice.currency} {invoice.amount.toFixed(2)} · {balance.toFixed(2)} outstanding</small>
          {invoice.url&&<a className="text-link" href={invoice.url} target="_blank" rel="noreferrer">Open invoice</a>}
          <ul className="list">{invoice.payments.map(payment=><li key={payment.id}><small>{istDate(payment.receivedAt)} · {invoice.currency} {payment.amount.toFixed(2)} received{payment.reference&&" · "+payment.reference}</small></li>)}</ul>
          {!lead.archived&&balance.gt(0)&&<details><summary>Record payment</summary><Form op="payment" id={lead.id}>
            <input type="hidden" name="invoiceId" value={invoice.id}/><input type="hidden" name="receiptId" value={randomUUID()}/>
            <div className="fields"><Field name="amount" title="Amount received" required/><Field name="received" title="Received date" type="date" value={istDate(now)} required/>
              <Field name="reference" title="Payment reference"/></div><div><button className="secondary">Save payment</button></div>
          </Form></details>}
        </article>;
      })}
    </div></Disclosure>
    <div id="renewals"><Disclosure title="Renewals" open={renewals.length>0}><div className="stack">
      {!lead.archived&&<Form op="renewal" id={lead.id}>
        <input type="hidden" name="renewalId" value={randomUUID()}/>
        <div className="fields"><Field name="title" title="Renewal name" required/><Field name="due" title="Renewal due date" type="date" required/>
          <Field name="reminderDays" title="Remind days before due" type="number" value="30" required/></div><div><button className="secondary">Add renewal</button></div>
      </Form>}
      {renewals.map(item=><article className="item" key={item.id}>
        <div className="row between"><strong>{item.title}</strong><Badge value={item.endedAt?"Ended":istDate(item.dueAt)<istDate(now)?"Overdue":+renewalReminder(item.dueAt,item.reminderDays)<=+now?"Due soon":"Scheduled"}/></div>
        <small>Due {istDate(item.dueAt)} · Reminder {item.reminderDays} days before</small>
        {!lead.archived&&!item.endedAt&&<details><summary>Update renewal</summary><div className="stack">
          <Form op="renewalNext" id={lead.id} className="filters"><input type="hidden" name="renewalId" value={item.id}/><input type="hidden" name="previousDue" value={+item.dueAt}/>
            <Field name="due" title="Next renewal date" type="date" required/><button className="secondary">Record renewal</button></Form>
          <Form op="renewalEnd" id={lead.id}><input type="hidden" name="renewalId" value={item.id}/><div><button className="secondary danger">End renewal tracking</button></div></Form>
        </div></details>}
      </article>)}
      {!renewals.length&&<Empty>No renewals tracked.</Empty>}
    </div></Disclosure></div>
    {!lead.archived&&<Link className="text-link" href={"/clients?lead="+lead.id}>View client history</Link>}
  </>;
}
