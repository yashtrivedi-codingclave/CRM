// Call from the website server after its existing enquiry handling succeeds.
// Keep the submission ID stable across retries.
export async function forwardEnquiry(payload:{submissionId:string;formName:string;name:string;message:string;[key:string]:unknown}) {
  const url=process.env.CRM_URL;
  const key=process.env.CRM_WEBSITE_SECRET;
  if(!url||!key) return {forwarded:false};
  const response=await fetch(new URL("/api/intake",url),{
    method:"POST",
    headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
    body:JSON.stringify(payload),
    signal:AbortSignal.timeout(8000),
  });
  return {forwarded:response.ok,retry:response.status===429||response.status>=500};
}
