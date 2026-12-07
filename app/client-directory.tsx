import Link from "next/link";
import { notFound } from "next/navigation";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { scope } from "@/lib/auth";
import { date } from "@/lib/crm";
import { Badge, Empty, Field, Heading } from "./ui";

type Staff={id:string;role:string};

export async function ClientDirectory({user,leadId,search,page}:{user:Staff;leadId?:string;search?:string;page:number}) {
  const visible={archived:false,...scope(user)};
  if(leadId) {
    const anchor=await db.lead.findFirst({where:{id:leadId,...visible},include:{contact:true}});
    if(!anchor) notFound();
    const leads=await db.lead.findMany({
      where:{...visible,...(anchor.company.trim()?{company:{equals:anchor.company.trim(),mode:"insensitive" as const}}:{contactId:anchor.contactId,company:""})},
      orderBy:[{updatedAt:"desc"},{id:"asc"}],skip:(page-1)*25,take:26,
      include:{contact:true,handoff:{include:{owner:{select:{name:true}}}},activities:{where:{kind:"Proposal link"},select:{id:true,body:true,status:true},orderBy:{createdAt:"desc"},take:10}},
    });
    const contacts=[...new Map(leads.slice(0,25).map(lead=>[lead.contact.id,lead.contact])).values()];
    const href=(next:number)=>"/clients?"+new URLSearchParams({lead:leadId,page:String(next)});
    return <><Heading title={anchor.company||anchor.contact.name} description="Client history across your accessible opportunities." actions={<Link className="secondary" href="/clients">All clients</Link>}/>
      <div className="grid dashboard">
        <section className="panel"><div className="panel-head"><h2>Contacts on this page</h2></div>
          {contacts.map(contact=><div className="item" key={contact.id}><strong>{contact.name}</strong><small>{[contact.email,contact.phone].filter(Boolean).join(" · ")}</small></div>)}
        </section>
        <section className="panel"><div className="panel-head"><h2>Opportunities and proposals</h2></div>
          {leads.slice(0,25).map(lead=><article className="item" key={lead.id}>
            <div className="row between"><Link className="text-link" href={"/leads/"+lead.id}>{lead.title}</Link><Badge value={lead.stage}/></div>
            <small>{lead.contact.name} · Updated {date(lead.updatedAt)}</small>
            {lead.handoff&&<small>Project handoff · {lead.handoff.owner?.name??"Unassigned"}{lead.handoff.kickoffAt&&" · Kickoff "+date(lead.handoff.kickoffAt)}</small>}
            {lead.activities.map(proposal=><div className="row" key={proposal.id}><a href={"/api/proposal/"+proposal.id} className="text-link" target="_blank" rel="noreferrer">{proposal.body}</a><Badge value={proposal.status??"Draft"}/></div>)}
          </article>)}
          <div className="row">{page>1&&<Link className="secondary" href={href(page-1)}>Previous</Link>}{leads.length>25&&<Link className="secondary" href={href(page+1)}>Next page</Link>}</div>
        </section>
      </div></>;
  }
  const term=(search??"").trim().slice(0,250).toLowerCase();
  const list=await db.$queryRaw<{id:string;name:string;count:number}[]>`
    WITH leads AS (
      SELECT l.id, l."updatedAt",
        CASE WHEN btrim(l.company)='' THEN 'contact:'||c.id ELSE 'company:'||lower(btrim(l.company)) END AS key,
        COALESCE(NULLIF(btrim(l.company),''),c.name) AS name,
        (${term} = '' OR strpos(lower(l.company), ${term})>0 OR strpos(lower(c.name), ${term})>0
          OR strpos(lower(COALESCE(c.email,'')), ${term})>0) AS matches
      FROM "Lead" l JOIN "Contact" c ON c.id=l."contactId"
      WHERE NOT l.archived ${user.role==="ADMIN"?Prisma.empty:Prisma.sql`AND l."ownerId"=${user.id}`}
    ), grouped AS (
      SELECT *, COUNT(*) OVER (PARTITION BY key)::int AS count,
        bool_or(matches) OVER (PARTITION BY key) AS matching_group,
        row_number() OVER (PARTITION BY key ORDER BY "updatedAt" DESC, id) AS rank FROM leads
    )
    SELECT id,name,count FROM grouped WHERE rank=1 AND matching_group
    ORDER BY "updatedAt" DESC, id OFFSET ${(page-1)*25} LIMIT 26
  `;
  const href=(next:number)=>"/clients?"+new URLSearchParams({search:term,page:String(next)});
  return <><Heading title="Clients" description="Find a company or contact and see their accessible deals, proposals and projects."/>
    <section className="panel flow"><form className="filters"><Field title="Search clients" name="search" value={search}/><button className="primary">Search</button></form>
      {list.length?<ul className="list">{list.slice(0,25).map(client=><li className="item row between" key={client.id}>
        <Link className="text-link" href={"/clients?lead="+client.id}>{client.name}</Link><small>{client.count} opportunities</small>
      </li>)}</ul>:<Empty>No clients match this search.</Empty>}
      <div className="row">{page>1&&<Link className="secondary" href={href(page-1)}>Previous</Link>}{list.length>25&&<Link className="secondary" href={href(page+1)}>Next page</Link>}</div>
    </section></>;
}
