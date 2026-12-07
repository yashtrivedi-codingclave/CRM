import { notFound } from "next/navigation";
import { staff } from "@/lib/auth";
import { Shell,Heading } from "@/app/ui";
import { ImportForm } from "./form";
export default async function Page(){
  const user=await staff();
  if(user.role!=="ADMIN") notFound();
  return <Shell path="/settings" user={user}><Heading title="Import leads" description="Upload a CSV, map its columns, and review rows before saving."/><ImportForm/></Shell>;
}
