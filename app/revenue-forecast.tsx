import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { scope } from "@/lib/auth";
import { forecastProbability, istDate, istDateInput } from "@/lib/client-operations";
import { Empty, Field, Heading } from "./ui";

export async function RevenueForecast({user,month}:{user:{id:string;role:string};month?:string}) {
  const selected=month&&/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)&&month<"9999"?month:istDate(new Date()).slice(0,7);
  const start=istDateInput(selected+"-01");
  const [year,index]=selected.split("-").map(Number);
  const next=istDateInput(new Date(Date.UTC(year,index,1)).toISOString().slice(0,10));
  const range={gte:start,lt:next};
  const [forecast,received,won]=await Promise.all([
    db.lead.groupBy({by:["stage","currency","winProbability"],where:{...scope(user),archived:false,expectedCloseAt:range,stage:{notIn:["WON","LOST"]}},_count:true,_sum:{budget:true}}),
    db.$queryRaw<{currency:string;amount:Prisma.Decimal}[]>`
      SELECT i.currency, sum(p.amount) AS amount FROM "Payment" p
      JOIN "Invoice" i ON p."invoiceId"=i.id
      JOIN "Lead" l ON i."leadId"=l.id
      WHERE p."receivedAt">=${start} AND p."receivedAt"<${next}
        ${user.role==="ADMIN"?Prisma.empty:Prisma.sql`AND l."ownerId"=${user.id}`}
      GROUP BY i.currency
    `,
    db.lead.groupBy({by:["currency"],where:{...scope(user),stage:"WON",handoff:{createdAt:range}},_sum:{value:true}}),
  ]);
  const codes=[...new Set([...forecast,...won,...received].map(item=>item.currency))].sort();
  const amount=(value:Prisma.Decimal|number)=>new Prisma.Decimal(value).toFixed(2);
  return <><Heading title="Revenue forecast" description="Compare open deals expected to close, won value and received payments by month."/>
    <div className="flow">
      <form className="panel filters"><Field name="month" title="Forecast month" type="month" value={selected}/><button className="primary">Apply month</button></form>
      <section className="panel"><div className="panel-head"><h2>Monthly totals by currency</h2></div>
        <p className="muted">Weighted forecast multiplies each estimated budget by its win probability. Payments count on their recorded receipt date.</p>
        {codes.length?<div className="table-scroll"><table className="table"><thead><tr>
          <th scope="col">Currency</th><th scope="col">Open deals</th><th scope="col">Estimated pipeline</th><th scope="col">Weighted forecast</th><th scope="col">Won value</th><th scope="col">Payments received</th>
        </tr></thead><tbody>{codes.map(code=>{
          const rows=forecast.filter(row=>row.currency===code);
          const pipeline=rows.reduce((sum,row)=>sum.add(row._sum.budget??0),new Prisma.Decimal(0));
          const weighted=rows.reduce((sum,row)=>sum.add(new Prisma.Decimal(row._sum.budget??0).mul(row.winProbability??forecastProbability[row.stage]??0).div(100)),new Prisma.Decimal(0));
          return <tr key={code}><th scope="row">{code}</th><td>{rows.reduce((sum,row)=>sum+row._count,0)}</td><td>{amount(pipeline)}</td><td>{amount(weighted)}</td>
            <td>{amount(won.find(row=>row.currency===code)?._sum.value??0)}</td><td>{amount(received.find(row=>row.currency===code)?.amount??0)}</td></tr>;
        })}</tbody></table></div>:<Empty>No forecast, won deals or receipts for this month.</Empty>}
      </section>
    </div></>;
}
