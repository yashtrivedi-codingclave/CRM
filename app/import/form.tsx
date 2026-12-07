"use client";
import { useActionState } from "react";
import { importCsv } from "./actions";
const fields:Record<string,string>={name:"Contact name",email:"Email",phone:"Phone",company:"Company",title:"Opportunity",serviceInterest:"Service",message:"Enquiry"};
export function ImportForm(){
  const [state,action,pending]=useActionState(importCsv,{});
  return <form action={action} className="panel flow"><label>CSV file<input type="file" name="file" accept=".csv,text/csv"/></label>
    {state.error&&<p className="notice" role="alert">{state.error}</p>}
    {state.headers&&<div className="fields" key={JSON.stringify([state.headers,state.mapping])}>{Object.entries(fields).map(([key,name])=><label key={key}>{name}<select name={key} defaultValue={state.mapping?.[key]}><option value="">Skip column</option>{state.headers?.map(h=><option key={h}>{h}</option>)}</select></label>)}</div>}
    <div className="row"><button className="secondary" name="intent" value="preview" disabled={pending}>Preview rows</button>{state.headers&&<><label className="check"><input type="checkbox" name="allowDuplicates"/>Create opportunities for matching contacts</label><button className="primary" name="intent" value="commit" disabled={pending}>Import data</button></>}</div>
    {state.rows&&<div className="table-scroll"><table className="table"><thead><tr><th>Row</th><th>Name</th><th>Result</th></tr></thead><tbody>{state.rows.map(row=><tr key={row.index}><td>{row.index}</td><td>{row.name}</td><td>{row.status}</td></tr>)}</tbody></table></div>}
  </form>;
}
