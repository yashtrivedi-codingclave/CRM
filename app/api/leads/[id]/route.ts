import { currentUser,scope } from "@/lib/auth";
import { db } from "@/lib/db";
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}) {
  const user=await currentUser();
  if(!user) return new Response(null,{status:401});
  const {id}=await params;
  const lead=await db.lead.findFirst({where:{id,...scope(user),...(user.role==="ADMIN"?{}:{archived:false})},include:{
    contact:{select:{name:true,email:true,phone:true}},
    owner:{select:{id:true,name:true}},activities:{orderBy:{createdAt:"desc"},take:30,select:{id:true,kind:true,body:true,channel:true,direction:true,status:true,createdAt:true,actor:{select:{id:true,name:true}}}},
    calls:{orderBy:{occurredAt:"desc"},take:30},tasks:{orderBy:{dueAt:"asc"},take:30},
  }});
  if(!lead) return new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
  return Response.json(lead,{headers:{"Cache-Control":"private, no-store"}});
}
