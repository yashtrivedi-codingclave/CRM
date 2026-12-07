import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
export async function GET() {
  const user=await currentUser();
  if(!user || user.role!=="ADMIN") return new Response(null,{status:403});
  await db.audit.create({data:{actorId:user.id,action:"lead.export",target:"workspace"}});
  const cell=(input:unknown)=>{let value=String(input??"");if(/^\s*[=+\-@\t\r]/.test(value))value="'"+value;return '"'+value.replaceAll('"','""')+'"';};
  const stream=new ReadableStream<Uint8Array>({
    async start(controller){
      const encoder=new TextEncoder();
      const write=(values:unknown[])=>controller.enqueue(encoder.encode(values.map(cell).join(",")+"\r\n"));
      write(["Name","Company","Email","Phone","Opportunity","Source","Service","Stage","Owner","Budget","Currency","Won Value","Archived","Created UTC"]);
      let cursor:string|undefined;
      do {
        const batch=await db.lead.findMany({orderBy:{id:"asc"},where:cursor?{id:{gt:cursor}}:{},take:500,include:{contact:true,owner:true}});
        for(const row of batch)write([row.contact.name,row.company,row.contact.email,row.contact.phone,row.title,row.source,row.serviceName,row.stage,row.owner?.name,row.budget,row.currency,row.value,row.archived,row.createdAt.toISOString()]);
        cursor=batch.length===500?batch[499].id:undefined;
      } while(cursor);
      controller.close();
    }
  });
  return new Response(stream,{headers:{"content-type":"text/csv; charset=utf-8","content-disposition":"attachment; filename=codivra-leads.csv","cache-control":"no-store"}});
}
