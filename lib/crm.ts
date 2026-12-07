import { parsePhoneNumberFromString } from "libphonenumber-js";
import { Prisma, Stage } from "@prisma/client";
import { z } from "zod";

export const stages = Object.values(Stage);
export const services = ["Website Development","Mobile Apps","E-commerce Development","Custom Software","UI/UX","Cloud and DevOps","Maintenance","SEO","Google Business Profile Optimization","Social Media Management","Other"];
export const sources = ["Website","WhatsApp","Phone","Email","Referral","Walk-in","LinkedIn","Instagram","Facebook","CSV","Other"];
export const label = (s:string) => s.toLowerCase().replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());
export const date = (d:Date) => new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}).format(d);
export const phone = (value:string) => {
  if (!value.trim()) return "";
  const parsed = parsePhoneNumberFromString(value,"IN");
  if (!parsed?.isValid()) throw new Error("Enter a valid phone number with its country code.");
  return parsed.number;
};
export const short = z.string().trim().max(250);
export const notes = z.string().trim().max(30000);
export const money = z.string().regex(/^\d{1,13}(\.\d{1,2})?$/).or(z.literal(""));
export const currency = z.string().regex(/^[A-Z]{3}$/).refine(value=>Intl.supportedValuesOf("currency").includes(value));
export const localDate = (value:string) => z.iso.datetime({offset:true}).parse(value.length===16 ? value+":00+05:30" : value);
export const contactInput = z.object({name:short.min(1), email:z.email().or(z.literal("")).default(""), phone:short.default("")});
export async function contact(tx:Prisma.TransactionClient, input:z.infer<typeof contactInput>) {
  const email = input.email.toLowerCase();
  const number = phone(input.phone);
  const keys = [email && "email:"+email,number && "phone:"+number].filter(Boolean).sort();
  for (const key of keys) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
  const matches = await tx.identity.findMany({where:{key:{in:keys}}});
  const ids = [...new Set(matches.map(x=>x.contactId))];
  if (ids.length>1) return {conflict:ids,person:null};
  const person = ids[0]
    ? await tx.contact.findUniqueOrThrow({where:{id:ids[0]}})
    : await tx.contact.create({data:{name:input.name,email:input.email||null,phone:input.phone||null}});
  await tx.identity.createMany({data:keys.map(key=>({key,contactId:person.id})),skipDuplicates:true});
  return {person,conflict:[]};
}
