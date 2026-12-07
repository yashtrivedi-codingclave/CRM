import { db } from "@/lib/db";
import { calendarFeed, validCalendarToken } from "@/lib/calendar";

export async function GET(_:Request,{params}:{params:Promise<{token:string}>}) {
  const key=validCalendarToken((await params).token);
  const user=key?await db.user.findUnique({where:{calendarKey:key,active:true},select:{id:true}}):null;
  if(!user) return new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
  return new Response(await calendarFeed(user.id),{headers:{
    "Content-Type":"text/calendar; charset=utf-8","Cache-Control":"private, no-store",
    "X-Robots-Tag":"noindex, nofollow","Referrer-Policy":"no-referrer",
  }});
}
