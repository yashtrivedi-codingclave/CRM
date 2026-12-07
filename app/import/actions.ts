"use server";
import { parse } from "csv-parse/sync";
import { db } from "@/lib/db";
import { staff } from "@/lib/auth";
import { contactInput, phone,short,notes } from "@/lib/crm";
import { digest,intake } from "@/lib/intake";

export type ImportState={csv?:string,headers?:string[],mapping?:Record<string,string>,rows?:{index:number,name:string,status:string}[],error?:string};
const fields=["name","email","phone","company","title","serviceInterest","message"];
export async function importCsv(previous:ImportState,form:FormData):Promise<ImportState>{
  const user=await staff();
  if(user.role!=="ADMIN") return {error:"Admin access required."};
  try {
    const file=form.get("file");
    const csv=file instanceof File&&file.size?file.size<=350000?await file.text():"":previous.csv||"";
    if(!csv) return {error:"Choose a CSV file under 350 KB."};
    const [headers,...rows]=parse(csv,{bom:true,skip_empty_lines:true,max_record_size:30000}) as string[][];
    if(!headers?.length || !rows.length || rows.length>500 || headers.length>40 || new Set(headers).size!==headers.length) return {error:"Use unique column headers and between 1 and 500 rows."};
    const mapping=Object.fromEntries(fields.map(f=>[f,String(form.get(f)??previous.mapping?.[f]??headers.find(h=>h.toLowerCase()===f.toLowerCase())??"")]));
    const approve=form.get("intent")==="commit" && previous.csv===csv && fields.every(f=>previous.mapping?.[f]===mapping[f]);
    const result:NonNullable<ImportState["rows"]>=[];
    for(const [index,row] of rows.entries()){
      const input=Object.fromEntries(fields.map(f=>[f,(row[headers.indexOf(mapping[f])]||"").trim()]));
      let status="Ready";
      try {
        const person=contactInput.parse(input);
        const normalized=phone(person.phone);
        short.parse(input.company);short.parse(input.title);short.parse(input.serviceInterest);notes.parse(input.message);
        const keys=[person.email&&"email:"+person.email.toLowerCase(),normalized&&"phone:"+normalized].filter(Boolean);
        const matching=await db.identity.findMany({where:{key:{in:keys}}});
        const duplicate=matching.length>0;
        if(duplicate) status="Possible duplicate contact";
        if(approve && (!duplicate||form.get("allowDuplicates")==="on")){
          const externalId=digest(csv)+"-"+index;
          const saved=await intake("CSV",externalId,person,{company:input.company,subject:input.title||"Imported enquiry",serviceInterest:input.serviceInterest,message:input.message});
          status=saved.duplicate?"Previously imported":saved.leadId?"Imported":"Sent to review";
        } else if(approve&&duplicate) status="Skipped · possible duplicate";
      } catch {status="Invalid contact or field"; }
      result.push({index:index+2,name:input.name,status});
    }
    if(approve) await db.audit.create({data:{actorId:user.id,action:"csv.import",target:digest(csv),detail:{rows:result.length,imported:result.filter(r=>r.status==="Imported").length}}});
    return {csv,headers,mapping,rows:result};
  } catch {return {error:"The CSV could not be parsed or saved."};}
}
