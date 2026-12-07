import "dotenv/config";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
import { db } from "../lib/db";

const base=process.env.BETTER_AUTH_URL||"http://127.0.0.1:3000";
const password="LocalCRM-demo-2026!";
const child=(path:string,...args:string[])=>execFileSync(process.execPath,["node_modules/tsx/dist/cli.mjs",path,...args],{stdio:"inherit"});
async function verifyCsv(admin:import("playwright-core").Page){
  const token=randomUUID();
  await admin.goto(base+"/import");
  const csv=Buffer.from("full_name,email,title\nVerification Import,csv-"+token+"@example.test,CSV enquiry\n");
  await admin.getByLabel("CSV file").setInputFiles({name:"verify.csv",mimeType:"text/csv",buffer:csv});
  await admin.getByRole("button",{name:"Preview rows"}).click();
  const mapping=admin.locator('select[name="name"]');
  const error=admin.locator("form").getByRole("alert");
  await mapping.or(error).waitFor({timeout:15000});
  assert.equal(await error.count(),0,(await error.allTextContents()).join(" "));
  await mapping.selectOption("full_name");
  await admin.getByRole("button",{name:"Preview rows"}).click();
  await admin.getByText("Ready",{exact:true}).waitFor();
  await admin.getByRole("button",{name:"Import data"}).click();
  await admin.getByText("Imported",{exact:true}).waitFor();
  assert.ok(await db.lead.findFirst({where:{source:"CSV",contact:{email:"csv-"+token+"@example.test"}}}));
}
async function verify(){
  assert.match(process.env.DATABASE_URL||"",/@(127\.0\.0\.1|localhost):/);
  assert.equal(process.env.META_MODE,"mock");assert.equal(process.env.RESEND_MODE,"mock");
  assert.ok(process.env.CRM_TEST_BROWSER,"Set CRM_TEST_BROWSER to the installed Chrome or Edge executable.");
  const browser=await chromium.launch({executablePath:process.env.CRM_TEST_BROWSER,headless:true});
  try {
    async function login(email:string, mobile=false) {
      const page=await browser.newPage(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1440,height:900}});
      await page.goto(base+"/sign-in");
      await page.getByLabel("Work email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button",{name:"Sign in"}).click();
      await page.waitForURL(base+"/",{timeout:25000});
      await page.getByRole("heading",{name:"Sales overview"}).waitFor();
      return page;
    }
    if(process.argv.includes("--csv-only")) {
      const admin=await login("admin@example.test");
      await verifyCsv(admin);
      console.log("PASS: mapped CSV preview/import.");
      return;
    }
    const [admin,asha,rohan]=await Promise.all([login("admin@example.test"),login("asha@example.test",true),login("rohan@example.test")]);
    async function submit(path:string,payload:object){
      return fetch(base+path,{method:"POST",headers:{Authorization:"Bearer "+process.env.WEBSITE_SECRET,"Content-Type":"application/json"},body:JSON.stringify(payload)});
    }
    const sample=JSON.parse(await readFile("examples/website-intake.json","utf8"));
    const token=randomUUID();
    const testEmail="verify-"+token+"@example.test";
    let testPhone="";
    for(let n=100;n<200;n++){
      const candidate="+12025550"+n;
      if(!await db.identity.findUnique({where:{key:"phone:"+candidate}})){testPhone=candidate;break;}
    }
    assert.ok(testPhone,"Use a clean verification database.");
    const [asa,rd]=await Promise.all([
      db.user.findUniqueOrThrow({where:{email:"asha@example.test"}}),
      db.user.findUniqueOrThrow({where:{email:"rohan@example.test"}}),
    ]);
    const input={...sample,email:testEmail,phone:"",submissionId:token};
    const response=await submit("/api/intake",input);
    assert.equal(response.status,201,await response.clone().text());
    const {leadId}=await response.json();
    assert.equal((await submit("/api/intake",input)).status,200);
    assert.equal(await db.capture.count({where:{externalId:token}}),1);
    assert.equal((await db.activity.findFirstOrThrow({where:{leadId,kind:"Enquiry"}})).body,sample.message);
    assert.equal((await asha.goto(base+"/leads/"+leadId))?.status(),404);
    await admin.goto(base+"/leads/"+leadId);
    await admin.locator("summary").getByText("Assignment",{exact:true}).click();
    await admin.getByLabel("Lead owner").selectOption(asa.id);
    await admin.getByRole("button",{name:"Save assignment"}).click();
    await admin.getByText("Assigned to Asha Rao",{exact:true}).waitFor();
    assert.equal((await rohan.goto(base+"/leads/"+leadId))?.status(),404);
    assert.equal((await rohan.request.get(base+"/api/export")).status(),403);
    assert.equal((await rohan.request.get(base+"/api/leads/"+leadId)).status(),404);
    const asset=await db.attachment.create({data:{leadId,name:"Verification placeholder",publicId:"unconfigured-test",resourceType:"image",format:"jpg",bytes:1,status:"ready"}});
    assert.equal((await rohan.request.get(base+"/api/media/"+asset.id)).status(),404);
    await db.attachment.delete({where:{id:asset.id}});
    await asha.goto(base+"/leads/"+leadId+"?action=call");
    const call=asha.locator("details").filter({has:asha.locator("summary").getByText("Log call",{exact:true})});
    await call.getByLabel("Customer number").fill(testPhone);
    await call.getByLabel("Customer’s words and discussion").fill("Customer requested UPI checkout and a Friday quotation.");
    await call.getByLabel("Budget discussed").fill("35000");
    await call.getByLabel("What Codivra promised").fill("Quote by Friday");
    await call.getByLabel("Follow-up task",{exact:true}).fill("Send quotation");
    await call.getByLabel("Follow-up due (IST)").fill("2026-12-11T15:00");
    await call.getByRole("button",{name:"Save call notes"}).click();
    await asha.getByText("Customer requested UPI checkout and a Friday quotation.",{exact:true}).waitFor();
    const callRow=await db.call.findFirstOrThrow({where:{leadId}});
    assert.equal(callRow.actorId,asa.id);
    assert.equal((callRow.details as Record<string,string>).budget,"35000");
    const task=await db.task.findFirstOrThrow({where:{leadId,title:"Send quotation"}});
    assert.equal(task.ownerId,asa.id);
    await asha.goto(base+"/leads/"+leadId+"?action=email");
    const email=asha.locator("details").filter({has:asha.locator("summary").getByText("Email reply",{exact:true})});
    await email.getByLabel("Subject",{exact:true}).fill("Proposal");
    await email.getByLabel("Message",{exact:true}).fill("Mock proposal for UPI storefront");
    await email.getByRole("button",{name:"Record mock reply"}).click();
    await asha.getByText("Mock Sent",{exact:true}).waitFor();
    const outgoing=await db.activity.findFirstOrThrow({where:{leadId,channel:"Email",direction:"Outbound"}});
    child("scripts/mock.ts","resend",testEmail,"Mock inbound proposal reply",outgoing.id);
    const firstPhone=await submit("/api/intake",{...sample,submissionId:token+"-phone",email:"",phone:testPhone});
    assert.equal(firstPhone.status,201);
    const demo=await db.lead.findUniqueOrThrow({where:{id:(await firstPhone.json()).leadId}});
    child("scripts/mock.ts","meta",testPhone,"Mock WhatsApp message");
    child("scripts/worker.ts","--once");
    assert.ok(await db.activity.findFirst({where:{leadId,body:"Mock inbound proposal reply",status:"Mock received"}}));
    assert.ok(await db.activity.findFirst({where:{leadId:demo.id,body:"Mock WhatsApp message",status:"Mock received"}}));
    await admin.goto(base+"/leads/"+demo.id);
    assert.equal(await admin.getByRole("link",{name:"Call via Phone"}).getAttribute("href"),"tel:"+testPhone);
    const second=await submit("/api/intake",{...sample,submissionId:token+"-other",email:"",phone:testPhone});
    assert.equal(second.status,201);
    const ambiguousBody="Mock ambiguous WhatsApp message "+token;
    child("scripts/mock.ts","meta",testPhone,ambiguousBody);
    child("scripts/worker.ts","--once");
    const ambiguous=await db.capture.findFirst({where:{leadId:null,payload:{path:["body"],equals:ambiguousBody}}});
    assert.ok(ambiguous?.candidates.includes(demo.id));
    await admin.goto(base+"/settings");
    const queueItem=admin.locator("section").getByRole("heading",{name:"Work queue"});
    await queueItem.waitFor();
    await admin.getByText(ambiguousBody,{exact:true}).waitFor();
    await admin.goto(base+"/leads/"+leadId);
    await admin.locator("summary").getByText("Assignment",{exact:true}).click();
    await admin.getByLabel("Lead owner").selectOption(rd.id);
    await admin.getByRole("button",{name:"Save assignment"}).click();
    await admin.getByText("Assigned to Rohan Das",{exact:true}).waitFor();
    assert.equal((await db.task.findUniqueOrThrow({where:{id:task.id}})).ownerId,rd.id);
    assert.equal((await db.call.findUniqueOrThrow({where:{id:callRow.id}})).actorId,asa.id);
    assert.equal((await asha.goto(base+"/leads/"+leadId))?.status(),404);
    assert.equal((await rohan.goto(base+"/leads/"+leadId))?.status(),200);
    assert.equal((await rohan.request.get(base+"/api/leads/"+leadId)).status(),200);
    if (process.env.CRM_TEST_SCREENSHOT) {
      await admin.goto(base+"/");
      await admin.getByRole("heading",{name:"Sales overview"}).waitFor();
      await admin.screenshot({path:process.env.CRM_TEST_SCREENSHOT});
    }
    await verifyCsv(admin);
    console.log("PASS: sign-in, intake deduplication, scoped read/export/media, mobile call form, atomic task saving, mock replies, ambiguous intake, reassignment, preserved authorship, and mapped CSV preview/import.");
  } finally {await browser.close();}
}
verify().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>db.$disconnect());
