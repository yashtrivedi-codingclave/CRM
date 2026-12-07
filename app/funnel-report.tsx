import { Prisma, Stage } from "@prisma/client";
import { db } from "@/lib/db";
import { label } from "@/lib/crm";
import { Empty } from "./ui";

const milestones = [Stage.CONTACT_ATTEMPTED,Stage.CONNECTED,Stage.QUALIFIED,Stage.PROPOSAL_SENT,Stage.NEGOTIATION,Stage.WON];

export async function FunnelReport({where,now,total}:{
  where:{archived:boolean;ownerId?:string;createdAt?:{gte?:Date;lt?:Date}};
  now:Date;
  total:number;
}) {
  const filters=Prisma.sql`l."archived" = false
    ${where.ownerId?Prisma.sql`AND l."ownerId" = ${where.ownerId}`:Prisma.empty}
    ${where.createdAt?.gte?Prisma.sql`AND l."createdAt" >= ${where.createdAt.gte}`:Prisma.empty}
    ${where.createdAt?.lt?Prisma.sql`AND l."createdAt" < ${where.createdAt.lt}`:Prisma.empty}`;
  const [reached,aging]=await Promise.all([
    Promise.all(milestones.map(stage=>db.lead.count({where:{...where,OR:[
      {stage},{activities:{some:{kind:"Stage",OR:[{meta:{path:["to"],equals:stage}},{meta:{path:["from"],equals:stage}}]}}},
    ]}}))),
    db.$queryRaw<{stage:Stage;under2:number;under7:number;under14:number;older:number}[]>`
      SELECT stage,
        COUNT(*) FILTER (WHERE age < 2)::int AS "under2",
        COUNT(*) FILTER (WHERE age >= 2 AND age < 7)::int AS "under7",
        COUNT(*) FILTER (WHERE age >= 7 AND age < 14)::int AS "under14",
        COUNT(*) FILTER (WHERE age >= 14)::int AS older
      FROM (
        SELECT l.stage, EXTRACT(EPOCH FROM (${now}::timestamp - COALESCE(entered."createdAt", l."createdAt"))) / 86400 AS age
        FROM "Lead" l
        LEFT JOIN LATERAL (
          SELECT a."createdAt" FROM "Activity" a
          WHERE a."leadId" = l.id AND a.kind = 'Stage' AND a.meta->>'to' = l.stage::text
          ORDER BY a."createdAt" DESC LIMIT 1
        ) entered ON true
        WHERE ${filters} AND l.stage NOT IN ('WON','LOST')
      ) open_leads GROUP BY stage ORDER BY stage
    `,
  ]);
  return <div className="grid dashboard section-gap report-details">
    <section className="panel"><div className="panel-head"><h2>Recorded funnel milestones</h2></div>
      <p className="muted">Share of selected leads with each milestone recorded. Leads can skip stages.</p>
      <div className="list"><div className="item row between"><span>Leads created</span><strong>{total}</strong></div>{milestones.map((stage,index)=><div className="item row between" key={stage}><span>{label(stage)}</span><strong>{reached[index]} · {total?Math.round(reached[index]/total*100):0}%</strong></div>)}</div>
    </section>
    <section className="panel"><div className="panel-head"><h2>Time in current stage</h2></div>
      <p className="muted">Open leads by age since the latest stage change, or creation if no change was recorded.</p>
      {aging.length?<div className="table-scroll"><table className="table"><thead><tr><th>Stage</th><th>&lt;2 days</th><th>2–6 days</th><th>7–13 days</th><th>14+ days</th></tr></thead><tbody>{aging.map(row=><tr key={row.stage}><th scope="row">{label(row.stage)}</th><td>{row.under2}</td><td>{row.under7}</td><td>{row.under14}</td><td>{row.older}</td></tr>)}</tbody></table></div>:<Empty>No open leads in this date range.</Empty>}
    </section>
  </div>;
}
