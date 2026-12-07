import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowRight, CalendarClock, CircleDollarSign, Inbox, UsersRound } from "lucide-react";
import { Prisma,Stage } from "@prisma/client";
import { staff,scope } from "@/lib/auth";
import { db } from "@/lib/db";
import { date,label,sources,stages } from "@/lib/crm";
import { cap,metaCap,metaPeriod,mode } from "@/lib/delivery";
import { Area,Badge,Disclosure,Empty,Field,Form,Heading,initials,Select,Shell } from "@/app/ui";
import { LeadDetail } from "@/app/lead-detail";
import { Copy } from "@/app/sign-in/sign-in";
import { Notifications } from "@/app/notifications";
import { firstResponseActivity, overdueResponse, responseEscalationMinutes, responseReminderMinutes, savedLeadFilters } from "@/lib/sales-workflow";
import { FunnelReport } from "@/app/funnel-report";
import { ClientDirectory } from "@/app/client-directory";
import { ProjectHandoffs } from "@/app/project-handoffs";
import { RevenueForecast } from "@/app/revenue-forecast";
import { LeadRouting } from "@/app/lead-routing";
import { CalendarSettings } from "@/app/calendar-settings";
import { googleEvent } from "@/lib/calendar";

type User=Awaited<ReturnType<typeof staff>>;
type Query=Record<string,string|undefined>;
const validDate=(value?:string)=>value&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!isNaN(Date.parse(value))?new Date(value+"T00:00:00+05:30"):undefined;
const endDate=(value?:string)=>{const day=validDate(value);return day&&new Date(+day+86400000);};
const today = ()=>new Date(new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())+"T00:00:00+05:30");
const stageOptions=stages.map(s=>[s,label(s)] as [string,string]);
const ownerOptions=async()=> (await db.user.findMany({where:{active:true},orderBy:{name:"asc"},select:{id:true,name:true}})).map(u=>[u.id,u.name] as [string,string]);
const catalog=async()=> (await db.service.findMany({orderBy:{name:"asc"}})).map(s=>s.name);
const leadIncludes={contact:true,owner:true} as const;
type Lead=Prisma.LeadGetPayload<{include:typeof leadIncludes}>;
export default async function Page({params,searchParams}:{params:Promise<{section?:string[]}>,searchParams:Promise<Query>}) {
  const [route,q,user]=await Promise.all([params,searchParams,staff()]);
  const [section="",id,extra]=route.section??[];
  const admin=user.role==="ADMIN";
  if(extra || (id&&section!=="leads") || !["","leads","pipeline","clients","projects","inbox","calls","follow-ups","reports","forecast","settings","notifications"].includes(section) || (section==="settings"&&!admin)) notFound();
  const path=section?"/"+section:"/";
  const page=pageSkip(q.page)/25+1;
  if(section==="clients"||section==="projects"||section==="forecast") return <Shell user={user} path={path}>
    {q.error&&<p role="alert" className="notice">{q.error}</p>}
    {section==="clients"?<ClientDirectory user={user} leadId={q.lead} search={q.search} page={page}/>:section==="projects"?<ProjectHandoffs user={user} leadId={q.lead} page={page}/>:<RevenueForecast user={user} month={q.month}/>}
  </Shell>;
  return <Shell user={user} path={path}>{q.error&&<p role="alert" className="notice">{q.error}</p>}
    {id?<LeadDetail user={user} id={id} q={q}/>:section==="leads"||section==="pipeline"?<Leads user={user} q={q} board={section==="pipeline"}/>:section==="inbox"?<InboxPage user={user} q={q}/>:section==="calls"?<Calls user={user} q={q}/>:section==="follow-ups"?<Tasks user={user} q={q}/>:section==="settings"?<Settings q={q}/>:section==="notifications"?<Notifications user={user}/>:<Overview user={user} q={q} reports={section==="reports"}/>}
  </Shell>;
}
function LeadTable({leads,selectable=false}:{leads:Lead[];selectable?:boolean}) {
  if(!leads.length) return <Empty>No leads match this view.</Empty>;
  return <div className="table-scroll"><table className="table"><thead><tr>{selectable&&<th scope="col">Select</th>}<th scope="col">Lead</th><th scope="col">Stage</th><th scope="col">Source</th><th scope="col">Owner</th><th scope="col">Updated</th></tr></thead><tbody>{leads.map(lead=><tr key={lead.id}>{selectable&&<td><label className="lead-select"><input type="checkbox" name="leadIds" value={lead.id} aria-label={"Select "+lead.title}/></label></td>}<td><div className="row"><span className="avatar">{initials(lead.contact.name)}</span><div><Link href={"/leads/"+lead.id}>{lead.contact.name}</Link><span className="sub">{lead.company||lead.title}</span></div></div></td><td><Badge value={lead.stage}/></td><td>{lead.source}</td><td>{lead.owner?.name||"Unassigned"}</td><td>{date(lead.updatedAt)}</td></tr>)}</tbody></table></div>;
}
function Pages({path,q,more}:{path:string,q:Query,more:boolean}) {
  const page=Math.max(1,Math.min(10000,Number(q.page)||1));
  function href(next:number){return path+"?"+new URLSearchParams(Object.entries({...q,page:String(next)}).filter((e):e is [string,string]=>typeof e[1]==="string")).toString();}
  return <div className="row">{page>1&&<Link className="secondary" href={href(page-1)}>Previous</Link>}{more&&<Link className="secondary" href={href(page+1)}>Next page</Link>}</div>;
}
const pageSkip=(page?:string)=>Math.max(0,Math.min(9999,Math.trunc((Number(page)||1)-1)))*25;
async function Leads({user,q,board}:{user:User,q:Query,board:boolean}) {
  const admin=user.role==="ADMIN";
  const views=board?[]:await db.savedLeadView.findMany({where:{userId:user.id},orderBy:{name:"asc"}});
  const selectedView=views.find(view=>view.id===q.view);
  q={...savedLeadFilters((selectedView?.filters??{}) as Record<string,unknown>,admin),...q};
  const now=new Date();
  const myOverdue=q.attention==="my-overdue";
  const deadline=q.attention==="response"||q.attention==="escalated"
    ? overdueResponse(now,q.attention==="escalated"?responseEscalationMinutes:responseReminderMinutes)
    : undefined;
  const search=(q.search||"").slice(0,250);
  const activity=q.attention==="unread"?{direction:"Inbound",readAt:null}:q.attention==="missed"?{channel:"Phone",status:"Missed"}:null;
  const where:Prisma.LeadWhereInput={...scope(user),archived:admin&&q.archived==="yes",source:q.source||undefined,stage:stages.includes(q.stage as Stage)?q.stage as Stage:undefined,serviceName:q.service||undefined,
    ...(admin&&q.owner?{ownerId:q.owner==="unassigned"?null:q.owner}:{}),createdAt:{gte:validDate(q.from),lt:endDate(q.to)},
    ...(search?{OR:[{contact:{name:{contains:search,mode:"insensitive"}}},{contact:{phone:{contains:search}}},{contact:{email:{contains:search,mode:"insensitive"}}},{company:{contains:search,mode:"insensitive"}},{title:{contains:search,mode:"insensitive"}}]}:{}),
    ...(activity?{activities:{some:activity}}:{}),...(q.attention==="overdue"||myOverdue?{tasks:{some:{completedAt:null,dueAt:{lt:now},...(myOverdue?{ownerId:user.id}:{})}}}:{}),
    ...(deadline?{AND:[deadline,...(q.attention==="response"?[{ownerId:user.id}]:q.attention==="escalated"&&!admin?[{id:{in:[]}}]:[])]}:{})};
  const [leads,service,owners]=await Promise.all([db.lead.findMany({where,include:leadIncludes,orderBy:{updatedAt:"desc"},skip:pageSkip(q.page),take:26}),catalog(),admin?ownerOptions():[]]);
  const more=leads.length>25; if(more) leads.pop();
  const canAssign=admin&&!board&&q.archived!=="yes"&&leads.length>0;
  const filters=savedLeadFilters(q,admin);
  return <div className="flow"><Heading title={board?"Pipeline":"Leads"} description={board?"Track opportunities across each stage.":"Search and manage sales opportunities."} actions={<>{admin&&!board&&<><Link className="secondary" href="/settings#import">Import CSV</Link><a className="secondary" href="/api/export">Export CSV</a></>}<Link className="secondary" href={board?"/leads":"/pipeline"}>{board?"Table view":"Board view"}</Link></>}/>
    {!board&&<section className="panel flow"><div className="panel-head"><h2>Saved views</h2></div>
      <div className="row"><Link className="secondary" href="/leads">All leads</Link><Link className="secondary" href="/leads?attention=my-overdue">My overdue leads</Link><Link className="secondary" href="/leads?attention=response">My response deadlines</Link>{admin&&<><Link className="secondary" href="/leads?owner=unassigned">Unassigned leads</Link><Link className="secondary" href="/leads?attention=escalated">Escalated leads</Link></>}</div>
      {views.length>0&&<ul className="list">{views.map(view=><li className="item row between" key={view.id}><Link className="text-link" aria-current={selectedView?.id===view.id?"page":undefined} href={"/leads?view="+view.id}>{view.name}</Link><Form op="removeView"><input type="hidden" name="viewId" value={view.id}/><button className="secondary" aria-label={"Remove view "+view.name}>Remove</button></Form></li>)}</ul>}
      <Form op="saveView" className="filters">{Object.entries(filters).map(([key,value])=><input type="hidden" key={key} name={key} value={value}/>)}<label>View name<input name="name" maxLength={60} required/></label><button className="secondary">Save current filters</button></Form>
    </section>}
    {admin&&/^\d{1,2}$/.test(q.assigned||"")&&<p className="notice" role="status">Assignment saved for {q.assigned} leads.</p>}
    {q.new&&<Disclosure title="Create lead" open><Form op="create"><div className="fields"><Field name="name" title="Contact name" required/><Field name="title" title="Opportunity" required/><Field name="company" title="Company"/><Field name="phone" title="Phone" type="tel"/><Field name="email" title="Email" type="email"/><Select name="source" title="Source" values={sources}/><Select name="service" title="Service" values={service} value="Other"/>{admin&&<Select name="owner" title="Owner" values={[["auto","Automatic assignment"],["","Unassigned"],...owners]} value="auto"/>}</div><Area title="Enquiry or source context"/><div><button className="primary">Create lead</button></div></Form></Disclosure>}
    <form className="panel filters"><label className="search">Search<input type="search" name="search" defaultValue={search} placeholder="Name, phone, email or company"/></label><Select name="stage" title="Stage" values={stageOptions} empty="All stages" value={q.stage}/><Select name="source" title="Source" values={sources} empty="All sources" value={q.source}/><Select name="service" title="Service" values={service} empty="All services" value={q.service}/>{admin&&<Select name="owner" title="Owner" values={[["unassigned","Unassigned"],...owners]} empty="All owners" value={q.owner}/>}<Select name="attention" title="Attention" values={[["unread","Unread"],["missed","Missed calls"],["overdue","Overdue follow-ups"],["my-overdue","My overdue leads"],["response","My response deadlines"],...(admin?[["escalated","Escalated leads"] as [string,string]]:[])]} empty="Any" value={q.attention}/><Field name="from" type="date" title="From" value={q.from}/><Field name="to" type="date" title="Through" value={q.to}/>{admin&&<label className="check"><input type="checkbox" name="archived" value="yes" defaultChecked={q.archived==="yes"}/>Archived</label>}<button className="primary">Apply filters</button></form>
    {board?<div className="board">{stages.filter(s=>!q.stage||s===q.stage).map(stage=><section key={stage} className="column"><div className="row between"><Badge value={stage}/><span>{leads.filter(l=>l.stage===stage).length}</span></div>{leads.filter(l=>l.stage===stage).map(l=><Link key={l.id} href={"/leads/"+l.id}><strong>{l.title}</strong><small className="sub">{l.contact.name} · {l.owner?.name||"Unassigned"}</small></Link>)}</section>)}</div>:<div className="panel">{canAssign?<Form op="bulkAssign"><div className="filters"><Select name="owner" title="Assign selected leads to" empty="Select active staff" values={owners}/><button className="primary">Assign selected</button></div><LeadTable leads={leads} selectable/></Form>:<LeadTable leads={leads}/>}</div>}
    <Pages path={board?"/pipeline":"/leads"} q={q} more={more}/>
  </div>;
}
async function Overview({user,q,reports}:{user:User,q:Query,reports:boolean}) {
  const where={archived:false,...scope(user),...(reports?{createdAt:{gte:validDate(q.from),lt:endDate(q.to)}}:{})};
  const now=new Date(), opening=today();
  const [count,stage,recent,openTasks,unread,unassigned,missed,values,nextTasks,breakdown,performance,noNext,done,responseSamples,wonValues]=await Promise.all([
    db.lead.count({where}),db.lead.groupBy({by:["stage"],where,_count:true}),db.lead.findMany({where,include:leadIncludes,orderBy:{updatedAt:"desc"},take:5}),
    db.task.count({where:{lead:where,completedAt:null,dueAt:{lt:now}}}),
    db.activity.count({where:{lead:where,channel:{in:["Email","WhatsApp"]},direction:"Inbound",readAt:null}}),
    db.lead.count({where:{...where,ownerId:user.role==="ADMIN"?null:user.id,...(user.role==="ADMIN"?{}:{stage:"NEW",createdAt:{gte:opening}})}}),
    db.call.count({where:{lead:where,outcome:"Missed"}}),
    db.lead.groupBy({by:["currency"],where:{...where,stage:{notIn:["WON","LOST"]}},_sum:{budget:true}}),
    db.task.findMany({where:{lead:where,completedAt:null},include:{lead:true},orderBy:{dueAt:"asc"},take:5}),
    db.lead.groupBy({by:["source","serviceName","stage"],where,_count:true}),
    db.lead.groupBy({by:["ownerId","stage"],where,_count:true}),
    db.lead.count({where:{...where,stage:{notIn:["WON","LOST"]},tasks:{none:{completedAt:null}}}}),
    db.task.count({where:{lead:where,completedAt:{not:null}}}),
    reports?db.lead.findMany({where,select:{createdAt:true,activities:{where:firstResponseActivity,orderBy:{createdAt:"asc"},take:1}},take:500,orderBy:{createdAt:"desc"}}):[],
    db.lead.groupBy({by:["currency"],where:{...where,stage:"WON"},_sum:{value:true}}),
  ]);
  const won=stage.find(s=>s.stage==="WON")?._count||0;
  const lost=stage.find(s=>s.stage==="LOST")?._count||0;
  const owners=new Map(await ownerOptions());
  const stats=[[UsersRound,"Active workspace leads",count,"/leads"],[Inbox,"Unread messages",unread,"/inbox?view=unread"],[CalendarClock,"Overdue follow-ups",openTasks,"/follow-ups?view=overdue"],[CircleDollarSign,"Won opportunities",won,"/leads?stage=WON"]] as const;
  const aggregate=(key:"source"|"serviceName")=>[...new Set(breakdown.map(row=>row[key]))].map(name=>({name,total:breakdown.filter(row=>row[key]===name).reduce((sum,row)=>sum+row._count,0),won:breakdown.filter(row=>row[key]===name&&row.stage==="WON").reduce((sum,row)=>sum+row._count,0)}));
  const responseTimes=responseSamples.flatMap(sample=>sample.activities.map(a=>Math.max(0,(+a.createdAt-+sample.createdAt)/60000)));
  return <><Heading title={reports?"Reports":"Sales overview"} description={reports?"Pipeline and follow-up metrics for your accessible leads.":"Track enquiries, conversations and upcoming work."} actions={!reports&&<Link className="secondary" href="/reports">View reports <ArrowRight size={15}/></Link>}/>
    {reports&&<form className="panel filters section-gap"><Field name="from" type="date" title="Lead created from" value={q.from}/><Field name="to" type="date" title="Through" value={q.to}/><button className="primary">Apply date range</button></form>}
    <div className="grid metrics">{stats.map(([Icon,name,value,href])=><Link className="stat" key={name} href={href}><span className="stat-icon"><Icon size={19}/></span><strong>{value}</strong><span>{name}</span></Link>)}</div>
    <div className="grid dashboard"><div className="flow"><section className="panel"><div className="panel-head"><h2>Pipeline by stage</h2><Link href="/pipeline">Open board</Link></div><div className="chart">{stages.map(s=>{const n=stage.find(x=>x.stage===s)?._count||0;return <div className="bar-row" key={s}><span>{label(s)}</span><span className="bar" aria-hidden="true"><i style={{width:(n/Math.max(1,...stage.map(x=>x._count))*100)+"%"}}/></span><strong>{n}</strong></div>;})}</div></section>
    {!reports?<section className="panel"><div className="panel-head"><h2>Recent leads</h2><Link href="/leads">View all</Link></div><LeadTable leads={recent}/></section>:<>{(["source","serviceName"] as const).map(key=><section className="panel" key={key}><div className="panel-head"><h2>Leads and wins by {key==="source"?"source":"service"}</h2></div><div className="table-scroll"><table className="table"><thead><tr><th>Category</th><th>Leads</th><th>Won</th><th>Lead-to-win</th></tr></thead><tbody>{aggregate(key).map(x=><tr key={x.name}><td>{x.name}</td><td>{x.total}</td><td>{x.won}</td><td>{Math.round(100*x.won/x.total)}%</td></tr>)}</tbody></table></div></section>)}</>}
    </div><div className="flow"><section className="panel"><div className="panel-head"><h2>Needs attention</h2></div><div className="list"><div className="item row between"><Link href={user.role==="ADMIN"?"/leads?owner=unassigned":"/leads?stage=NEW"}>{user.role==="ADMIN"?"Unassigned leads":"New today"}</Link><strong>{unassigned}</strong></div><div className="item row between"><Link href="/calls?outcome=Missed">Logged missed calls</Link><strong>{missed}</strong></div><div className="item row between"><Link href={user.role==="ADMIN"?"/leads?attention=escalated":"/leads?attention=response"}>Response deadlines</Link><Link className="text-link" href="/notifications">Notifications</Link></div><div className="item row between"><span>Open leads without a task</span><strong>{noNext}</strong></div><div className="item row between"><span>Lost opportunities</span><strong>{lost}</strong></div>{reports&&<><div className="item row between"><span>Win rate of closed leads</span><strong>{won+lost?Math.round(won/(won+lost)*100)+"%":"—"}</strong></div><div className="item row between"><span>Completed follow-ups</span><strong>{done}</strong></div><div className="item row between"><span>Average first recorded response</span><strong>{responseTimes.length?Math.round(responseTimes.reduce((a,b)=>a+b,0)/responseTimes.length)+" min":"—"}</strong></div></>}</div></section>
    <section className="panel"><div className="panel-head"><h2>{reports?"Open and won value":"Next follow-ups"}</h2>{!reports&&<Link href="/follow-ups">View all</Link>}</div>{reports?<>{values.map(v=><div className="item" key={v.currency}>Open estimate · {v.currency} {v._sum.budget?.toString()||"0"}</div>)}{wonValues.map(v=><div className="item" key={v.currency}>Won value · {v.currency} {v._sum.value?.toString()||"0"}</div>)}</>:nextTasks.length?nextTasks.map(t=><div className="item" key={t.id}><Link className="text-link" href={"/leads/"+t.leadId}>{t.title}</Link><small>{t.lead.title} · {date(t.dueAt)}</small></div>):<Empty>No open follow-ups.</Empty>}</section>
    {reports&&<section className="panel"><div className="panel-head"><h2>Performance by owner</h2></div>{[...new Set(performance.map(p=>p.ownerId))].map(id=>{const rows=performance.filter(p=>p.ownerId===id);return <div className="item" key={id??"unassigned"}><strong>{id?owners.get(id)||"Former staff":"Unassigned"}</strong><small>{rows.reduce((sum,p)=>sum+p._count,0)} leads · {rows.find(p=>p.stage==="WON")?._count||0} won</small></div>;})}</section>}
    </div></div>{reports&&<FunnelReport where={where} now={now} total={count}/>}</>;
}
async function InboxPage({user,q}:{user:User,q:Query}){
  const admin=user.role==="ADMIN";
  const channel=q.channel==="Email"?"Email":"WhatsApp";
  const view=q.view||"all";
  const leadScope={...scope(user),archived:false,...(view==="mine"?{ownerId:user.id}:admin&&view==="unassigned"?{ownerId:null}:{})};
  const entries=await db.activity.findMany({where:{channel,lead:leadScope,...(view==="unread"?{direction:"Inbound",readAt:null}:{})},include:{lead:{include:{contact:true,owner:true,tasks:{where:{completedAt:null},orderBy:{dueAt:"asc"},take:1}}}},distinct:["leadId"],orderBy:{createdAt:"desc"},skip:pageSkip(q.page),take:26});
  const rows=view==="awaiting"?entries.filter(item=>item.direction==="Inbound"):entries;
  return <><Heading title="Inbox" description="Customer conversations and manual interaction logs by opportunity."/><div className="panel flow"><div className="row">{["WhatsApp","Email"].map(c=><Link className={channel===c?"primary":"secondary"} href={"/inbox?channel="+c} key={c}>{c}</Link>)}<Badge value={mode(channel)}/></div><div className="row">{["all","unread","awaiting","mine",...(admin?["unassigned"]:[])].map(v=><Link key={v} className={view===v?"primary":"secondary"} href={"/inbox?channel="+channel+"&view="+v}>{v==="awaiting"?"Awaiting reply":v==="mine"?"Assigned to me":label(v)}</Link>)}</div>
  {rows.length?<div className="list">{rows.slice(0,25).map(entry=><div className="item" key={entry.id}><div className="row between"><Link className="text-link" href={"/leads/"+entry.leadId+"?channel="+channel+"#timeline"}>{entry.lead.contact.name} · {entry.lead.title}</Link><Badge value={entry.status||entry.kind}/></div><small>{entry.lead.owner?.name||"Unassigned"} · {date(entry.createdAt)}{entry.lead.tasks[0]&&" · Next "+entry.lead.tasks[0].title}</small><p>{entry.body.slice(0,240)}</p></div>)}</div>:<Empty>No conversations in this view.</Empty>}
  <Pages path="/inbox" q={q} more={entries.length>25}/></div></>;
}
async function Calls({user,q}:{user:User,q:Query}) {
  const calls=await db.call.findMany({where:{lead:{...scope(user),archived:false},outcome:q.outcome},include:{lead:{include:{contact:true}},actor:true},orderBy:{occurredAt:"desc"},skip:pageSkip(q.page),take:26});
  return <><Heading title="Calls" description="Review logged discussions and callbacks." actions={<Link className="secondary" href="/leads?new=1">New caller</Link>}/><section className="panel flow"><form className="filters"><Select name="outcome" title="Outcome" empty="All calls" value={q.outcome} values={["Connected","No answer","Missed","Busy","Wrong number","Callback requested","Failed"]}/><button className="secondary">Apply</button></form>{calls.length?<div className="list">{calls.slice(0,25).map(c=><article className="item" key={c.id}><div className="row between"><Link className="text-link" href={"/leads/"+c.leadId+"#timeline"}>{c.lead.contact.name} · {c.lead.title}</Link><Badge value={c.outcome}/></div><small>{c.actor.name} · {c.direction} · {date(c.occurredAt)}</small><p>{c.notes}</p></article>)}</div>:<Empty>No calls match this view.</Empty>}<Pages path="/calls" q={q} more={calls.length>25}/></section></>;
}
async function Tasks({user,q}:{user:User,q:Query}) {
  const view=q.view||"today", start=today(), next=new Date(+start+86400000);
  const tasks=await db.task.findMany({where:{lead:{...scope(user),archived:false},completedAt:view==="completed"?{not:null}:null,dueAt:view==="today"?{gte:start,lt:next}:view==="upcoming"?{gte:next}:view==="overdue"?{lt:new Date()}:undefined},include:{lead:true,owner:true},orderBy:{dueAt:"asc"},skip:pageSkip(q.page),take:26});
  return <><Heading title="Follow-ups" description="See what’s due and keep each opportunity moving."/><div className="flow"><CalendarSettings calendarKey={user.calendarKey} open={q.calendar==="1"}/><section className="panel flow"><div className="row">{["today","upcoming","overdue","completed"].map(v=><Link className={v===view?"primary":"secondary"} key={v} href={"/follow-ups?view="+v}>{label(v)}</Link>)}</div>{tasks.length?tasks.slice(0,25).map(t=><article className="item" key={t.id}><div className="row between"><div><strong>{t.title}</strong><small>{t.kind} · {date(t.dueAt)} · {t.owner?.name||"Unassigned"} · <Link href={"/leads/"+t.leadId}>{t.lead.title}</Link></small></div>{!t.completedAt&&<Form op="complete" id={t.leadId}><input type="hidden" name="taskId" value={t.id}/><input type="hidden" name="return" value="tasks"/><button className="secondary">Complete</button></Form>}</div>{t.notes&&<p>{t.notes}</p>}{!t.completedAt&&t.ownerId===user.id&&<a className="text-link" href={googleEvent(t.kind,t.dueAt)} target="_blank" rel="noreferrer">Add to Google Calendar</a>}{!t.completedAt&&<details><summary>Reschedule</summary><Form op="reschedule" id={t.leadId} className="row"><input type="hidden" name="taskId" value={t.id}/><input type="hidden" name="return" value="tasks"/><Field name="due" title="New due time (IST)" type="datetime-local" required/><button className="secondary">Save</button></Form></details>}</article>):<Empty>No follow-ups in this view.</Empty>}<Pages path="/follow-ups" q={q} more={tasks.length>25}/></section></div></>;
}
async function Settings({q}:{q:Query}){
  const [users,queue,events,services,contacts,deliveries,media,unassigned,flags]=await Promise.all([db.user.findMany({orderBy:{name:"asc"}}),db.capture.findMany({where:{leadId:null},take:30,orderBy:{receivedAt:"desc"}}),db.webhookEvent.findMany({where:{completedAt:null},take:20,orderBy:{createdAt:"desc"}}),catalog(),db.contact.findMany({orderBy:{name:"asc"},take:200}),db.delivery.groupBy({by:["channel"],where:{OR:[{channel:"Email",period:new Date().toISOString().slice(0,7)},{channel:"WhatsApp",period:metaPeriod()}]},_count:true}),db.attachment.aggregate({where:{createdAt:{gte:new Date(new Date().toISOString().slice(0,7)+"-01T00:00:00Z")}},_sum:{bytes:true}}),db.lead.count({where:{ownerId:null,archived:false}}),db.activity.findMany({where:{kind:"Admin review requested"},include:{lead:true},take:20,orderBy:{createdAt:"desc"}})]);
  const candidates=await db.lead.findMany({where:{id:{in:[...new Set(queue.flatMap(c=>c.candidates))]}},include:{contact:true}});
  const fallback=queue.some(c=>!c.candidates.length)?await db.lead.findMany({where:{archived:false},orderBy:{updatedAt:"desc"},include:{contact:true},take:100}):[];
  const invite=q.invite?new URL("/sign-in?token="+q.invite,process.env.BETTER_AUTH_URL||"http://localhost:3000").toString():null;
  return <><Heading title="Admin settings" description="Manage access, intake and operational limits."/><div className="flow">
    <section className="panel"><div className="panel-head"><h2>Work queue</h2><Link href="/leads?owner=unassigned">{unassigned} unassigned</Link></div>{flags.map(flag=><div className="item" key={flag.id}><Link className="text-link" href={"/leads/"+flag.leadId}>{flag.lead.title}</Link><p>{flag.body}</p></div>)}{queue.map(event=><div className="item" key={event.id}><strong>{event.provider} · {date(event.receivedAt)}</strong><p>{String((event.payload as Record<string,unknown>).body||"")}</p>{(event.candidates.length>0||fallback.length>0)&&<Form op="resolve" className="row"><input type="hidden" name="capture" value={event.id}/><Select name="lead" title="Attach to opportunity" empty="Select a lead" values={(event.candidates.length?candidates.filter(l=>event.candidates.includes(l.id)):fallback).map(l=>[l.id,l.contact.name+" · "+l.title])}/><button className="secondary">Resolve</button></Form>}</div>)}{!queue.length&&!flags.length&&<Empty>No intake requires review.</Empty>}</section>
    <Disclosure title="Staff and invitations" open={Boolean(invite)}>{invite&&<p className="notice">Private invitation for {q.recipient} · expires in 24 hours <Copy value={invite} label="Copy link"/></p>}<Form op="invite" className="filters"><Field title="Work email" name="email" type="email" required/><Select name="role" title="Role" values={[["SALES","Sales"],["ADMIN","Admin"]]}/><button className="primary">Create invitation</button></Form>{users.map(u=><div className="item row between" key={u.id}><div><strong>{u.name}</strong><small>{u.email} · {label(u.role)} · {u.active?"Active":"Deactivated"}</small></div>{u.active&&<div className="row">{["revoke","deactivate"].map(op=><Form op={op} key={op}><input type="hidden" name="staffId" value={u.id}/><button className="secondary">{op==="revoke"?"Revoke sessions":"Deactivate"}</button></Form>)}</div>}</div>)}</Disclosure>
    <Disclosure title="Integrations and webhook processing" open><div className="item">Website intake · {process.env.WEBSITE_SECRET?"Configured":"Needs a server secret"}</div><div className="item">Resend · <Badge value={mode("Email")}/> · {deliveries.find(d=>d.channel==="Email")?._count||0} / {cap("EMAIL_MONTHLY_CAP",1500)} reserved this month · {cap("EMAIL_DAILY_CAP",50)} daily cap</div><div className="item">Meta WhatsApp · <Badge value={mode("WhatsApp")}/> · {deliveries.find(d=>d.channel==="WhatsApp")?._count||0} / {metaCap()} reserved this month</div><div className="item">Cloudinary · {process.env.CLOUDINARY_URL?"Configured":"Disconnected"} · {media._sum.bytes||0} / {cap("MEDIA_MONTHLY_BYTES",250000000)} upload bytes this month</div><div className="item">Phone · <Badge value="Manual"/> · device dialer and staff call logs</div>{events.map(event=><div className="item" key={event.id}><strong>{event.provider} · {event.attempts>=6?"Needs attention":"Pending"}</strong><small>{event.error||"Waiting for worker"} · {event.attempts} attempts</small>{event.attempts>=6&&<Form op="retry"><input type="hidden" name="event" value={event.id}/><div><button className="secondary">Retry event</button></div></Form>}</div>)}</Disclosure>
    <Disclosure title="CSV import"><div id="import"><a className="text-link" href="/import">Map and preview a lead file</a></div></Disclosure>
    <LeadRouting services={services} owners={users.filter(u=>u.active&&u.role==="SALES").map(u=>[u.id,u.name])}/>
    <Disclosure title="Service catalog"><div className="row section-gap">{services.map(s=><Badge key={s} value={s}/>)}</div><Form op="service" className="filters"><Field name="name" title="New service" required/><button className="secondary">Add service</button></Form></Disclosure>
    <Disclosure title="Merge duplicate contacts"><Form op="merge" className="filters"><Select title="Duplicate" name="from" empty="Choose a contact" values={contacts.map(c=>[c.id,c.name+" · "+(c.email||c.phone||c.id)])}/><Select title="Keep" name="to" empty="Choose a contact" values={contacts.map(c=>[c.id,c.name+" · "+(c.email||c.phone||c.id)])}/><button className="secondary">Merge contacts</button></Form></Disclosure>
  </div></>;
}
