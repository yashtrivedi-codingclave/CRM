import { createHmac } from "node:crypto";
import { Webhook } from "svix";
import { db } from "@/lib/db";
import { equal,digest } from "@/lib/intake";
export async function GET(request:Request,{params}:{params:Promise<{provider:string}>}) {
  const {provider}=await params;
  const query=new URL(request.url).searchParams;
  const token=process.env.META_VERIFY_TOKEN;
  if(provider==="meta" && token && query.get("hub.mode")==="subscribe" && equal(query.get("hub.verify_token")||"",token)) return new Response(query.get("hub.challenge")||"");
  return new Response(null,{status:403});
}
export async function POST(request:Request,{params}:{params:Promise<{provider:string}>}) {
  const {provider}=await params;
  const raw=await request.text();
  if(raw.length>250000) return new Response(null,{status:413});
  let id=provider+":"+digest(raw);
  try {
    if(provider==="meta" && process.env.META_MODE==="live" && process.env.META_APP_SECRET) {
      const expected="sha256="+createHmac("sha256",process.env.META_APP_SECRET).update(raw).digest("hex");
      if(!equal(request.headers.get("x-hub-signature-256")||"",expected)) return new Response(null,{status:401});
    } else if(provider==="resend" && process.env.RESEND_MODE==="live" && process.env.RESEND_WEBHOOK_SECRET) {
      const h=Object.fromEntries(["svix-id","svix-timestamp","svix-signature"].map(key=>[key,request.headers.get(key)||""]));
      new Webhook(process.env.RESEND_WEBHOOK_SECRET).verify(raw,h);
      id="resend:"+h["svix-id"];
    } else return new Response(null,{status:404});
  } catch { return new Response(null,{status:401}); }
  try {
    const payload=JSON.parse(raw);
    await db.webhookEvent.upsert({where:{id},create:{id,provider,payload},update:{}});
    return Response.json({stored:true});
  } catch { return new Response(null,{status:503}); }
}
