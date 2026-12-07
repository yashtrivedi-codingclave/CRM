import { db } from "@/lib/db";
import { Badge, Disclosure, Form, Select } from "./ui";

const modes:[string,string][]=[["DISABLED","Remove rule"],["OWNER","Fixed sales owner"],["WORKLOAD","Least open workload"],["UNASSIGNED","Keep unassigned"]];

export async function LeadRouting({services,owners}:{services:string[];owners:[string,string][]}) {
  const rules=await db.routingRule.findMany({include:{owner:{select:{name:true,active:true}}},orderBy:{service:"asc"}});
  return <div id="routing"><Disclosure title="Automatic lead routing" open={rules.length>0}>
    <div className="stack">
      <p className="muted">Service rules override the workspace default. Rules apply to new intake and leads saved with automatic assignment.</p>
      {rules.map(rule=><div className="item row between" key={rule.service}>
        <div><strong>{rule.service==="*"?"Workspace default":rule.service}</strong><small>{rule.owner?.name}{rule.owner&&!rule.owner.active?" · Inactive":""}</small></div>
        <Badge value={modes.find(([mode])=>mode===rule.mode)?.[1]??rule.mode}/>
      </div>)}
      <Form op="routingRule" className="filters">
        <Select title="Service rule" name="service" values={[["*","Workspace default"],...services]}/>
        <Select title="Routing method" name="mode" values={modes} value="WORKLOAD"/>
        <Select title="Fixed sales owner" name="owner" values={owners} empty="Choose active sales staff"/>
        <button className="secondary">Save routing rule</button>
      </Form>
    </div>
  </Disclosure></div>;
}
