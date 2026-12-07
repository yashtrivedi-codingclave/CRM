import { Prisma } from "@prisma/client";

export const responseReminderMinutes = 60;
export const responseEscalationMinutes = 240;

export const firstResponseActivity: Prisma.ActivityWhereInput = {
  OR: [
    {direction:"Outbound", channel:{in:["Email","WhatsApp"]}, status:{in:["Accepted","Sent","Delivered","Read"]}},
    {direction:"Outbound", channel:"Phone", kind:{startsWith:"Call"}, status:{in:["Connected","Callback requested"]}},
    {kind:"Manual interaction", direction:"Outbound"},
  ],
};

export function overdueResponse(now: Date, minutes: number): Prisma.LeadWhereInput {
  return {
    archived:false,
    stage:{notIn:["WON","LOST"]},
    createdAt:{lte:new Date(+now-minutes*60_000)},
    activities:{none:firstResponseActivity},
  };
}

const filterNames = ["search","stage","source","service","owner","attention","from","to","archived"];

export function savedLeadFilters(values: Record<string, unknown>, admin: boolean) {
  return Object.fromEntries(filterNames
    .filter(key=>admin || !["owner","archived"].includes(key))
    .flatMap(key=>typeof values[key]==="string" && values[key]!=="" ? [[key,values[key].slice(0,250)]] : []));
}

export const proposalTemplates: Record<string, {name:string; body:string}> = {
  website:{name:"Website development",body:"Goals and audience\n\nPages and functionality\n\nContent and integrations\n\nTimeline and milestones\n\nInvestment and payment terms\n\nApproval and next steps"},
  software:{name:"Custom software",body:"Business requirements\n\nScope and deliverables\n\nRoles and integrations\n\nMilestones and acceptance criteria\n\nInvestment, support and next steps"},
  marketing:{name:"Marketing services",body:"Goals and baseline\n\nChannels and deliverables\n\nReporting and success metrics\n\nMonthly investment\n\nStart date and next steps"},
};

export const proposalTransitions: Record<string,string[]> = {
  Draft:["Sent"],
  Sent:["Accepted","Declined"],
};
