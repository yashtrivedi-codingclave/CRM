import "dotenv/config";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { Role,Stage } from "@prisma/client";
import { z } from "zod";
import { db } from "../lib/db";
import { services } from "../lib/crm";
import { intake } from "../lib/intake";

async function createUser(name:string,email:string,password:string,role:Role,repeat=false){
  z.email().parse(email);
  z.string().min(12).max(128).parse(password);
  const id=randomUUID();
  const passwordHash=await hashPassword(password);
  const existing=repeat&&await db.user.findUnique({where:{email}});
  if(existing) return existing;
  return db.user.create({data:{id,name,email,role,emailVerified:true,accounts:{create:{id:randomUUID(),accountId:id,providerId:"credential",password:passwordHash}}}});
}
async function setup(){
  await db.service.createMany({data:services.map(name=>({name})),skipDuplicates:true});
  if(process.argv[2]==="admin-invite"){
    const email=z.email().parse(process.env.CRM_ADMIN_EMAIL?.trim().toLowerCase()||"");
    const origin=z.url({protocol:/^https?$/}).parse(process.env.BETTER_AUTH_URL);
    const token=randomBytes(32).toString("base64url");
    await db.$transaction(async tx=>{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(120541)`;
      if(await tx.user.count({where:{role:"ADMIN",active:true}})) throw new Error("An active Admin already exists. Use an invitation from Admin Settings.");
      await tx.invite.updateMany({where:{role:"ADMIN",usedAt:null},data:{expiresAt:new Date()}});
      await tx.invite.create({data:{hash:createHash("sha256").update(token).digest("hex"),email,role:"ADMIN",expiresAt:new Date(Date.now()+86400000)}});
    });
    console.log(new URL("/sign-in?token="+token,origin).href);
    return;
  }
  if(process.argv[2]==="admin"){
    if(await db.user.count({where:{role:"ADMIN",active:true}})) throw new Error("An active Admin already exists. Use an invitation.");
    await createUser(process.env.CRM_ADMIN_NAME||"CRM Administrator",process.env.CRM_ADMIN_EMAIL?.trim().toLowerCase()||"",process.env.CRM_ADMIN_PASSWORD||"","ADMIN");
    console.log("Administrator created.");
    return;
  }
  if(process.argv[2]!=="seed" || process.env.NODE_ENV==="production" || !/^postgres(?:ql)?:\/\/[^@]+@(localhost|127\.0\.0\.1):\d+\//.test(process.env.DATABASE_URL||"")) throw new Error("Fictional seed accounts are limited to local PostgreSQL.");
  const [admin,asha,rohan]=await Promise.all([createUser("Maya Kapoor","admin@example.test","LocalCRM-demo-2026!","ADMIN",true),createUser("Asha Rao","asha@example.test","LocalCRM-demo-2026!","SALES",true),createUser("Rohan Das","rohan@example.test","LocalCRM-demo-2026!","SALES",true)]);
  const projects=[
    ["Nia Mehta","Riverlane Studio","Online store with UPI","E-commerce Development","Website","PROPOSAL_SENT","35000",asha.id],
    ["Kabir Shah","Canopy Works","Field service mobile app","Mobile Apps","WhatsApp","QUALIFIED","120000",rohan.id],
    ["Ira Sen","Meridian Learning","Learning portal redesign","UI/UX","Referral","NEW","48000",null],
    ["Aarav Iyer","Northline Goods","Inventory integration","Custom Software","NEGOTIATION","NEGOTIATION","85000",asha.id],
    ["Meera Lal","Juniper Workshop","Website refresh","Website Development","Email","WON","49000",rohan.id],
    ["Zoya Jain","Mosaic Foods","Local listing cleanup","SEO","Phone","CONNECTED","18000",asha.id],
    ["Dev Malhotra","Sable Systems","Cloud migration","Cloud and DevOps","LinkedIn","CONTACT_ATTEMPTED","95000",rohan.id],
    ["Vihaan Bose","Papertrail Labs","Maintenance retainer","Maintenance","Website","ON_HOLD","23000",null],
  ] as const;
  for(const [index,p] of projects.entries()){
    const [name,company,subject,serviceInterest,source,stage,budget,ownerId]=p;
    const result=await intake(source==="NEGOTIATION"?"Referral":source,"seed-"+index,{name,email:"lead"+index+"@example.test",phone:index===0?"+12025550101":""},{company,subject,serviceInterest,message:"Fictional enquiry for "+subject.toLowerCase()+"."});
    if(result.duplicate || !result.leadId) continue;
    const leadId=result.leadId;
    await db.lead.update({where:{id:leadId},data:{stage:stage as Stage,budget,ownerId,value:stage==="WON"?budget:null}});
    if(index<4) await db.task.create({data:{leadId,ownerId,title:["Send quotation","Book discovery call","Review new enquiry","Confirm integration scope"][index],dueAt:new Date(Date.now()+(index-1)*86400000)}});
    if(index===0) await db.activity.create({data:{leadId,actorId:admin.id,kind:"Assignment",body:"Assigned to Asha Rao"}});
  }
  console.log("Seeded admin@example.test, asha@example.test and rohan@example.test. Password: LocalCRM-demo-2026!");
}
setup().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
