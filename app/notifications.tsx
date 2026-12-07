import Link from "next/link";
import { db } from "@/lib/db";
import { scope } from "@/lib/auth";
import { date } from "@/lib/crm";
import { Badge,Empty,Heading } from "./ui";

export async function Notifications({user}:{user:{id:string,role:string}}) {
  const lead={...scope(user),archived:false};
  const [events,tasks]=await Promise.all([
    db.activity.findMany({where:{lead,OR:[{direction:"Inbound",channel:{in:["Email","WhatsApp"]},readAt:null},{channel:"Phone",status:"Missed"},{kind:"Assignment",meta:{path:["to"],equals:user.id}}]},include:{lead:{select:{title:true}}},orderBy:{createdAt:"desc"},take:30}),
    db.task.findMany({where:{lead,completedAt:null,dueAt:{lt:new Date()}},include:{lead:{select:{title:true}}},orderBy:{dueAt:"asc"},take:25}),
  ]);
  return <><Heading title="Notifications" description="Assignments, unread replies, missed calls and overdue tasks."/><div className="grid dashboard">
    <section className="panel"><div className="panel-head"><h2>Lead activity</h2></div>{events.length?events.map(event=><article className="item" key={event.id}><div className="row between"><Link className="text-link" href={"/leads/"+event.leadId+"#timeline"}>{event.lead.title}</Link><Badge value={event.kind}/></div><small>{date(event.createdAt)}</small></article>):<Empty>No recent notifications.</Empty>}</section>
    <section className="panel"><div className="panel-head"><h2>Overdue follow-ups</h2><Link href="/follow-ups?view=overdue">View all</Link></div>{tasks.length?tasks.map(task=><article className="item" key={task.id}><Link className="text-link" href={"/leads/"+task.leadId}>{task.title}</Link><small>{task.lead.title} · {date(task.dueAt)}</small></article>):<Empty>No overdue follow-ups.</Empty>}</section>
  </div></>;
}
