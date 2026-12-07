import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
const globalDb = globalThis as typeof globalThis & { crmDb?: PrismaClient };
export const db = globalDb.crmDb ?? new PrismaClient({adapter:new PrismaPg({connectionString:process.env.DATABASE_URL})});
if (process.env.NODE_ENV !== "production") globalDb.crmDb = db;
