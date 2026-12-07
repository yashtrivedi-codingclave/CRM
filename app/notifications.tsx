import Link from "next/link";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { scope } from "@/lib/auth";
import { date } from "@/lib/crm";
import { Badge,Empty,Heading } from "./ui";
import { overdueResponse, responseEscalationMinutes, responseReminderMinutes } from "@/lib/sales-workflow";
import { istDate } from "@/lib/client-operations";

export async function Notifications({user}:{user:{id:string,role:string}}) {
  const lead={...scope(user),archived:false};
  const now=new Date();
  const admin=user.role==="ADMIN";
  const responses=(minutes:number,mine:boolean)=>db.lead.findMany({
    where:{...overdueResponse(now,minutes),...(mine?{ownerId:user.id}:{})},
    select:{id:true,title:true,createdAt:true,owner:{select:{name:true}}},
    orderBy:{createdAt:"asc"},take:25,
  });
  const [events,tasks,reminders,escalations,renewals]=await Promise.all([
    db.activity.findMany({where:{lead,OR:[{direction:"Inbound",channel:{in:["Email","WhatsApp"]},readAt:null},{channel:"Phone",status:"Missed"},{kind:"Assignment",meta:{path:["to"],equals:user.id}}]},include:{lead:{select:{title:true}}},orderBy:{createdAt:"desc"},take:30}),
    db.task.findMany({where:{lead,completedAt:null,dueAt:{lt:new Date()}},include:{lead:{select:{title:true}}},orderBy:{dueAt:"asc"},take:25}),
    responses(responseReminderMinutes,true),
    admin?responses(responseEscalationMinutes,false):[],
    db.$queryRaw<{id:string;leadId:string;title:string;dueAt:Date;opportunity:string}[]>`
      SELECT r.id, r."leadId", r.title, r."dueAt", l.title AS opportunity
      FROM "Renewal" r JOIN "Lead" l ON l.id=r."leadId"
      WHERE r."endedAt" IS NULL AND NOT l.archived
        AND r."dueAt" <= ${now}::timestamp + r."reminderDays" * interval '1 day'
        ${admin?Prisma.empty:Prisma.sql`AND l."ownerId"=${user.id}`}
      ORDER BY r."dueAt", r.id LIMIT 25
    `,
  ]);
  return <><Heading title="Notifications" description="Assignments, unread replies, missed calls and overdue tasks."/><div className="grid dashboard">
    {([{title:"My first-response reminders",path:"response",items:reminders,minutes:responseReminderMinutes},...(admin?[{title:"Escalated response deadlines",path:"escalated",items:escalations,minutes:responseEscalationMinutes}]:[])]).map(({title,path,items,minutes})=><section className="panel" key={path}>
      <div className="panel-head"><h2>{title}</h2><Link href={"/leads?attention="+path}>View all</Link></div>
      {items.length?items.map(item=><article className="item" key={item.id}><Link className="text-link" href={"/leads/"+item.id}>{item.title}</Link><small>{item.owner?.name??"Unassigned"} · Due {date(new Date(+item.createdAt+minutes*60_000))}</small></article>):<Empty>No overdue responses.</Empty>}
    </section>)}
    <section className="panel"><div className="panel-head"><h2>Lead activity</h2></div>{events.length?events.map(event=><article className="item" key={event.id}><div className="row between"><Link className="text-link" href={"/leads/"+event.leadId+"#timeline"}>{event.lead.title}</Link><Badge value={event.kind}/></div><small>{date(event.createdAt)}</small></article>):<Empty>No recent notifications.</Empty>}</section>
    <section className="panel"><div className="panel-head"><h2>Overdue follow-ups</h2><Link href="/follow-ups?view=overdue">View all</Link></div>{tasks.length?tasks.map(task=><article className="item" key={task.id}><Link className="text-link" href={"/leads/"+task.leadId}>{task.title}</Link><small>{task.lead.title} · {date(task.dueAt)}</small></article>):<Empty>No overdue follow-ups.</Empty>}</section>
    <section className="panel"><div className="panel-head"><h2>Renewal reminders</h2></div>
      {renewals.length?renewals.map(renewal=><article className="item" key={renewal.id}><Link className="text-link" href={"/leads/"+renewal.leadId+"#renewals"}>{renewal.title}</Link><small>{renewal.opportunity} · Due {istDate(renewal.dueAt)}</small></article>):<Empty>No upcoming renewals in their reminder window.</Empty>}
    </section>
  </div></>;
}
