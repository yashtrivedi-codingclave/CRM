import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { date } from "@/lib/crm";
import { HandoffForm } from "./deal-operations";
import { Badge, Empty, Heading } from "./ui";

export async function ProjectHandoffs({user,leadId,page}:{user:{id:string;role:string};leadId?:string;page:number}) {
  const admin=user.role==="ADMIN";
  const [projects,staff]=await Promise.all([
    db.projectHandoff.findMany({
      where:{leadId,lead:{archived:false},...(admin?{}:{OR:[{ownerId:user.id},{lead:{ownerId:user.id}}]})},
      include:{owner:{select:{name:true}},lead:{select:{title:true,company:true,stage:true,ownerId:true}}},
      orderBy:[{kickoffAt:{sort:"asc",nulls:"last"}},{createdAt:"desc"},{leadId:"asc"}],skip:leadId?0:(page-1)*25,take:26,
    }),
    admin&&leadId?db.user.findMany({where:{active:true},select:{id:true,name:true},orderBy:{name:"asc"}}):[],
  ]);
  if(leadId&&!projects.length) notFound();
  const owners=admin?staff.map(u=>[u.id,u.name] as [string,string]):undefined;
  return <><Heading title={leadId?projects[0].lead.title:"Project handoffs"} description="Keep kickoff plans, client assets and commitments with your won work." actions={leadId&&<Link className="secondary" href="/projects">All handoffs</Link>}/>
    <div className="flow">{projects.length?projects.slice(0,25).map(project=><section className="panel flow" key={project.leadId}>
      <div className="panel-head"><h2>{leadId?"Delivery checklist":project.lead.title}</h2><Badge value={project.lead.stage}/></div>
      <p className="muted">{[project.lead.company,project.owner?.name??"Unassigned",project.kickoffAt&&"Kickoff "+date(project.kickoffAt)].filter(Boolean).join(" · ")}</p>
      {leadId?<HandoffForm handoff={project} owners={owners} projectPage/>:<div className="row"><small>{new Set(project.checklist).size}/4 complete</small><Link className="text-link" href={"/projects?lead="+project.leadId}>Open handoff</Link></div>}
      {leadId&&(admin||project.lead.ownerId===user.id)&&<Link className="text-link" href={"/leads/"+leadId}>Open opportunity</Link>}
    </section>):<section className="panel"><Empty>No project handoffs yet.</Empty></section>}</div>
    {!leadId&&<div className="row section-gap">{page>1&&<Link className="secondary" href={"/projects?page="+(page-1)}>Previous</Link>}{projects.length>25&&<Link className="secondary" href={"/projects?page="+(page+1)}>Next page</Link>}</div>}
  </>;
}
