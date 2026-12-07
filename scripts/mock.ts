import "dotenv/config";
import { randomUUID } from "node:crypto";
import { db } from "../lib/db";
async function mock(){
  const channel=process.argv[2], input=process.argv[3], text=process.argv[4]||"Could you share the next steps for my project?";
  const id=randomUUID();
  if(channel==="meta" && process.env.META_MODE==="mock" && input && /^\+\d+$/.test(input)){
    await db.webhookEvent.create({data:{id,provider:"mock-meta",payload:{entry:[{changes:[{value:{contacts:[{profile:{name:"Mock WhatsApp Customer"}}],messages:[{from:input.slice(1),id,timestamp:Math.floor(Date.now()/1000),type:"text",text:{body:text}}]}}]}]}}});
  } else if(channel==="resend" && process.env.RESEND_MODE==="mock" && input?.includes("@")){
    const token=process.argv[5];
    await db.webhookEvent.create({data:{id,provider:"mock-resend",payload:{type:"email.received",data:{email_id:id,from:input,to:[token?"reply+"+token+"@example.test":"sales@example.test"],subject:"Re: Project enquiry",text}}}});
  } else throw new Error("Enable mock mode for the channel and provide an E.164 number or an email.");
  console.log("Queued mock event "+id);
}
mock().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>db.$disconnect());
