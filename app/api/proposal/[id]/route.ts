import { currentUser,scope } from "@/lib/auth";
import { db } from "@/lib/db";
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}) {
  const user=await currentUser();
  if(!user) return new Response(null,{status:401});
  const {id}=await params;
  const activity=await db.activity.findFirst({where:{id,kind:"Proposal link",lead:{...scope(user),...(user.role==="ADMIN"?{}:{archived:false})}}});
  const url=(activity?.meta as {url?:string}|undefined)?.url;
  if(!url || !url.startsWith("https://")) return new Response(null,{status:404});
  return new Response(null,{status:302,headers:{Location:url,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
}
