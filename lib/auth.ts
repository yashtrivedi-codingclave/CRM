import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
export const auth = betterAuth({
  database: prismaAdapter(db, { provider: "postgresql" }),
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
  rateLimit: { enabled: true },
});
export async function currentUser() {
  const data = await auth.api.getSession({ headers: await headers() });
  return data && await db.user.findFirst({where:{id:data.user.id,active:true}});
}
export async function staff() {
  const user = await currentUser();
  if (!user) redirect("/sign-in");
  return user;
}
export function scope(user: {id:string,role:string}) {
  return user.role === "ADMIN" ? {} : {ownerId:user.id};
}
