"use client";
import { useEffect,useState } from "react";
import { mutate } from "./actions";
const samples:Record<string,string>={Introduction:"Thanks for reaching out to Codivra Solutions. Could you share a little more about your project?",Portfolio:"Thanks for your time. Here are the relevant examples we discussed:",Quotation:"I’m following up with the scope and quotation we discussed.",Meeting:"Thanks for confirming. Please let me know if the meeting time needs to change.","Follow-up":"I’m checking in on the next steps we discussed. Do you have any updates?"};
export function Reply({id,channel,mode,requestId}:{id:string,channel:string,mode:string,requestId:string}) {
  const key="codivra-draft:"+id+":"+channel;
  const [body,setBody]=useState("");
  const [subject,setSubject]=useState("");
  useEffect(()=>{try{const saved=JSON.parse(sessionStorage.getItem(key)||"{}");setBody(saved.body||"");setSubject(saved.subject||"");}catch{}},[key]);
  const save=(body:string,subject:string)=>{setBody(body);setSubject(subject);try{sessionStorage.setItem(key,JSON.stringify({body,subject}));}catch{}};
  const clear=()=>{save("","");};
  if(mode==="manual") return <p className="muted">This channel is in Manual mode. Use the customer app, then log the interaction.</p>;
  return <form action={mutate} className="stack"><input type="hidden" name="op" value="send"/><input type="hidden" name="id" value={id}/><input type="hidden" name="channel" value={channel}/><input type="hidden" name="requestId" value={requestId}/>
    {channel==="Email"&&<><label>Editable draft<select defaultValue="" onChange={e=>{if(e.target.value)save(samples[e.target.value],e.target.value);}}><option value="">Choose a draft</option>{Object.keys(samples).map(name=><option key={name}>{name}</option>)}</select></label><label>Subject<input name="subject" value={subject} onChange={e=>save(body,e.target.value)} maxLength={250}/></label></>}
    <label>Message<textarea name="body" required value={body} onChange={e=>save(e.target.value,subject)} maxLength={30000}/></label>
    <div className="row"><button className="primary">{mode==="mock"?"Record mock reply":"Send "+channel+" reply"}</button><button type="button" className="secondary" onClick={clear}>Clear draft</button></div>
  </form>;
}
export function WhatsAppLink({phone}:{phone:string}) {
  const [draft,setDraft]=useState("");
  return <div className="stack"><label>Optional WhatsApp draft<textarea value={draft} onChange={e=>setDraft(e.target.value)}/></label><div><a className="secondary" href={"https://wa.me/"+phone.slice(1)+(draft?"?text="+encodeURIComponent(draft):"")} target="_blank" rel="noreferrer">Open in WhatsApp</a></div><p className="muted">Opening the chat leaves the timeline unchanged. Use the manual log after the interaction.</p></div>;
}
