import Link from "next/link";
import { ArrowUpRight, AudioLines, Bell, BriefcaseBusiness, CalendarClock, ChartNoAxesColumnIncreasing, CircleDollarSign, CircleHelp, CodeXml, Columns3, ContactRound, House, Inbox, Phone, Plus, Settings2, UsersRound } from "lucide-react";
import { SignOut } from "./sign-in/sign-in";
import { mutate } from "./actions";
import { label } from "@/lib/crm";
import type { ReactNode } from "react";

const nav=[
  ["Overview","/",House],["Leads","/leads",ContactRound],["Pipeline","/pipeline",Columns3],
  ["Clients","/clients",UsersRound],["Projects","/projects",BriefcaseBusiness],["Inbox","/inbox",Inbox],["Calls","/calls",Phone],["Follow-ups","/follow-ups",CalendarClock],["Reports","/reports",ChartNoAxesColumnIncreasing],["Forecast","/forecast",CircleDollarSign],["Notifications","/notifications",Bell],
] as const;
export function Brand() {return <div className="brand"><span className="brand-icon"><CodeXml size={22}/></span><span>Codivra<span className="brand-sub">SOLUTIONS CRM</span></span></div>;}
export function Shell({user,path,children}:{user:{name:string,role:string},path:string,children:ReactNode}){
  const section=nav.find(([,href])=>href===path)?.[0]||"Settings";
  return <div className="shell"><aside className="sidebar"><Link href="/" aria-label="Codivra home"><Brand/></Link>
    <nav aria-label="Workspace"><div className="nav-title">WORKSPACE</div>{nav.map(([name,href,Icon])=><Link key={href} className={path===href?"active":""} aria-current={path===href?"page":undefined} href={href}><Icon size={17}/>{name}</Link>)}
    {user.role==="ADMIN"&&<><div className="nav-title manage">MANAGEMENT</div><Link href="/settings" className={path==="/settings"?"active":""}><Settings2 size={17}/>Admin Settings</Link></>}</nav>
    <div className="side-footer"><Link href="https://www.codivrasolutions.in/" target="_blank"><CircleHelp size={16}/> Company website <ArrowUpRight size={14}/></Link><div className="profile"><span className="avatar">{initials(user.name)}</span><div><strong>{user.name}</strong><small>{label(user.role)}</small></div></div><SignOut/></div>
  </aside><div className="workspace"><header className="topbar"><div><span>Workspace</span> <span aria-hidden="true">/</span> <strong>{section}</strong></div><Link className="primary" href="/leads?new=1"><Plus size={16}/> New lead</Link></header><main className="content">{children}</main></div></div>;
}
export function Heading({title,description,actions}:{title:string,description?:string,actions?:ReactNode}){
  return <div className="heading"><div><h1>{title}</h1>{description&&<p>{description}</p>}</div>{actions&&<div className="row">{actions}</div>}</div>;
}
export const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join("").toUpperCase();
export function Badge({value}:{value:string}){return <span className={"badge b-"+value.toLowerCase().replaceAll(" ","_")}>{label(value)}</span>;}
export function Empty({children}:{children:ReactNode}){return <div className="empty"><AudioLines size={22}/><p>{children}</p></div>;}
export function Form({op,id,children,className="stack"}:{op:string,id?:string,children:ReactNode,className?:string}){
  return <form action={mutate} className={className}><input type="hidden" name="op" value={op}/>{id&&<input type="hidden" name="id" value={id}/>} {children}</form>;
}
export function Field({name,title,value,type="text",required=false}:{name:string,title:string,value?:string,type?:string,required?:boolean}) {
  return <label>{title}<input name={name} type={type} defaultValue={value} required={required}/></label>;
}
export function Select({name,title,values,value,empty}:{name:string,title:string,values:(string|[string,string])[],value?:string,empty?:string}){
  return <label>{title}<select name={name} defaultValue={value??(empty?"":undefined)}>{empty&&<option value="">{empty}</option>}{values.map(item=>{const [key,text]=typeof item==="string"?[item,item]:item;return <option key={key} value={key}>{text}</option>;})}</select></label>;
}
export function Area({name="body",title,value,required=false}:{name?:string,title:string,value?:string,required?:boolean}) {
  return <label>{title}<textarea name={name} defaultValue={value} required={required} maxLength={30000}/></label>;
}
export function Disclosure({title,children,open=false}:{title:string,children:ReactNode,open?:boolean}){
  return <details className="panel disclosure" open={open||undefined}><summary>{title}</summary><div className="disclosure-content">{children}</div></details>;
}
