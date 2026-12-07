import Link from "next/link";
import { db } from "@/lib/db";
import { date } from "@/lib/crm";
import { proposalTemplates, proposalTransitions } from "@/lib/sales-workflow";
import { Area, Badge, Disclosure, Empty, Field, Form } from "./ui";

export async function Proposals({id,currency,archived,template}:{id:string;currency:string;archived:boolean;template?:string}) {
  const entries=await db.activity.findMany({where:{leadId:id,kind:"Proposal link"},orderBy:[{createdAt:"desc"},{id:"desc"}],take:50});
  const selected=template&&Object.hasOwn(proposalTemplates,template)?proposalTemplates[template]:undefined;
  return <section className="panel flow" id="proposals">
    <div className="panel-head"><h2>Proposals</h2></div>
    {!archived&&<Disclosure title="Add a proposal version" open={!!selected}>
      <div className="stack">
        <div className="row">{Object.entries(proposalTemplates).map(([key,value])=><Link className="secondary" key={key} href={`/leads/${id}?template=${key}#proposals`}>{value.name}</Link>)}</div>
        <Form op="proposal" id={id}>
          <Field name="name" title="Proposal name" value={selected?.name} required/>
          <Field name="url" title="Private document URL (HTTPS)" type="url" required/>
          <div className="fields"><Field name="amount" title="Amount"/><Field name="currency" title="Currency" value={currency} required/></div>
          <Area title="Proposal outline" value={selected?.body}/>
          <small className="muted">Set file permissions on the document host. Record the sent status after sharing it.</small>
          <div><button className="primary">Save proposal version</button></div>
        </Form>
      </div>
    </Disclosure>}
    {entries.length?entries.map(entry=>{
      const meta=entry.meta as {version?:number;amount?:string;currency?:string;content?:string;sentAt?:string;decidedAt?:string};
      const status=entry.status||"Draft";
      return <article className="item" key={entry.id}>
        <div className="row between"><strong>{entry.body}{meta.version? " · v"+meta.version:""}</strong><Badge value={status}/></div>
        <small>{[meta.amount&&`${meta.currency} ${meta.amount}`, meta.sentAt&&"Sent "+date(new Date(meta.sentAt)),meta.decidedAt&&"Decision "+date(new Date(meta.decidedAt))].filter(Boolean).join(" · ")}</small>
        {meta.content&&<details><summary>Proposal outline</summary><p>{meta.content}</p></details>}
        <div className="row"><a className="text-link" href={"/api/proposal/"+entry.id} target="_blank" rel="noreferrer">Open document</a>
          {!archived&&(proposalTransitions[status]??[]).map(next=><Form op="proposalStatus" id={id} key={next}><input type="hidden" name="proposalId" value={entry.id}/><button className="secondary" name="status" value={next}>Mark {next.toLowerCase()}</button></Form>)}</div>
      </article>;
    }):<Empty>No proposal versions yet.</Empty>}
  </section>;
}
