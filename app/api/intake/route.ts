import { equal,intake,websiteInput } from "@/lib/intake";
export async function POST(request:Request) {
  const secret=process.env.WEBSITE_SECRET;
  if(!secret || !equal(request.headers.get("authorization")||"","Bearer "+secret)) return new Response(null,{status:401});
  try {
    const raw=await request.text();
    if(raw.length>40000) return new Response(null,{status:413});
    const input=websiteInput.parse(JSON.parse(raw));
    const result=await intake("Website",input.submissionId,input,input);
    return Response.json(result,{status:result.duplicate?200:201});
  } catch (error) {
    if(error instanceof Error && error.message==="Intake rate limit") return Response.json({error:error.message},{status:429,headers:{"Retry-After":"60"}});
    if(error instanceof SyntaxError || (error instanceof Error && ["ZodError","Error"].includes(error.name) && error.message.includes("valid phone")) || (error instanceof Error && error.name==="ZodError")) return Response.json({error:"Invalid enquiry payload."},{status:400});
    return Response.json({error:"Intake temporarily unavailable."},{status:503});
  }
}
