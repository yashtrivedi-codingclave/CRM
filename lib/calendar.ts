import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "./db";

const secret=()=>process.env.BETTER_AUTH_SECRET;
function signature(key:string) {
  const value=secret();
  return value?createHmac("sha256",value).update("calendar:"+key).digest("base64url"):"";
}
export function calendarUrl(key:string) {
  const proof=signature(key);
  const base=process.env.BETTER_AUTH_URL;
  return base&&proof?new URL("/api/calendar/"+key+"."+proof,base).href:null;
}

export function validCalendarToken(token:string) {
  const match=/^([A-Za-z0-9_-]{32})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if(!match) return null;
  const expected=signature(match[1]);
  return expected&&timingSafeEqual(Buffer.from(expected),Buffer.from(match[2]))?match[1]:null;
}

const icsTime=(value:Date)=>value.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z");
const sixtyMinutes=3_600_000;
export function googleEvent(kind:string,dueAt:Date) {
  const dateRange=icsTime(dueAt)+"/"+icsTime(new Date(+dueAt+(kind==="Meeting"?60:15)*60_000));
  return "https://calendar.google.com/calendar/render?"+new URLSearchParams({action:"TEMPLATE",text:"CRM "+kind.toLowerCase(),dates:dateRange});
}

export async function calendarFeed(ownerId:string) {
  const now=new Date();
  const dateRange={gte:new Date(+now-7*24*sixtyMinutes),lt:new Date(+now+365*24*sixtyMinutes)};
  const [tasks,projects]=await Promise.all([
    db.task.findMany({where:{ownerId,completedAt:null,dueAt:dateRange,lead:{ownerId,archived:false}},select:{id:true,kind:true,dueAt:true,leadId:true}}),
    db.projectHandoff.findMany({where:{ownerId,kickoffAt:dateRange,lead:{archived:false}},select:{leadId:true,kickoffAt:true}}),
  ]);
  const events=[
    ...tasks.map(task=>({key:"task-"+task.id,title:task.kind==="Meeting"?"CRM meeting":"CRM follow-up",start:task.dueAt,path:"/leads/"+task.leadId,minutes:task.kind==="Meeting"?60:15})),
    ...projects.flatMap(project=>project.kickoffAt?[{key:"kickoff-"+project.leadId,title:"CRM project kickoff",start:project.kickoffAt,path:"/projects?lead="+project.leadId,minutes:60}]:[]),
  ];
  const base=process.env.BETTER_AUTH_URL;
  return [
    "BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Codivra//CRM//EN","CALSCALE:GREGORIAN","X-WR-CALNAME:Codivra CRM",
    ...events.flatMap(event=>[
      "BEGIN:VEVENT","UID:"+event.key+"@codivra-crm","DTSTAMP:"+icsTime(now),
      "DTSTART:"+icsTime(event.start),"DTEND:"+icsTime(new Date(+event.start+event.minutes*60_000)),
      "SUMMARY:"+event.title,...(base?["URL:"+new URL(event.path,base).href]:[]),
      "BEGIN:VALARM","ACTION:DISPLAY","DESCRIPTION:"+event.title,"TRIGGER:-PT15M","END:VALARM","END:VEVENT",
    ]),"END:VCALENDAR","",
  ].map(line=>line.match(/.{1,70}/g)?.join("\r\n ")??"").join("\r\n");
}
