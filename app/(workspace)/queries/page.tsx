import { and, desc, eq, sql } from "drizzle-orm";
import { MessageCircleQuestion } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { NewQuery } from "@/components/query/new-query";
import { Badge, Card, Empty, PageHead, Person, TabLinks } from "@/components/ui";
import { cn } from "@/lib/cn";
import { PRIORITY_LABEL, RFI_LABEL, RFI_TONE } from "@/lib/domain";
import { dueText, since, todayIn } from "@/lib/time";
import { db, rfis, users, workItems } from "@/server/db";
import { flat, isUuid, pageActor, type Search } from "@/server/page";
import { selectItems } from "@/server/register";
import { visibleItems } from "@/server/permissions";
import { visibleRfis } from "@/server/rfis";

export const metadata: Metadata = { title: "Site queries" };
export default async function Queries({ searchParams }: { searchParams: Search }) {
  const a = await pageActor();
  const q = await flat(searchParams);
  const tab = ["mine", "closed", "all"].includes(q.tab ?? "") ? q.tab! : "open";
  const open = sql`${rfis.status} not in ('accepted','closed')`;
  const where = { open, mine: and(open, eq(rfis.assigneeId, a.userId)), closed: sql`${rfis.status} in ('accepted','closed')`, all: undefined }[tab as "open"];
  const [rows, counts, preset] = await Promise.all([
    db
      .select({ r: rfis, who: users.name, dn: workItems.drawingNumber, code: workItems.code })
      .from(rfis)
      .leftJoin(users, eq(users.id, rfis.assigneeId))
      .leftJoin(workItems, eq(workItems.id, rfis.workItemId))
      .where(and(visibleRfis(a), where))
      .orderBy(sql`${rfis.status} in ('accepted','closed')`, rfis.dueDate, desc(rfis.createdAt))
      .limit(200),
    db.select({ open: sql<number>`count(*) filter (where ${open})::int`, mine: sql<number>`count(*) filter (where ${open} and ${rfis.assigneeId} = ${a.userId})::int`, all: sql<number>`count(*)::int` }).from(rfis).where(visibleRfis(a)),
    q.item && isUuid(q.item) ? selectItems(a, sql`${visibleItems(a)} and ${workItems.id} = ${q.item}`, [], 1) : [],
  ]);
  const c = counts[0]!;
  const today = todayIn(a.tz);
  const p = preset[0];
  return (
    <>
      <PageHead title="Site queries" note="Questions and problems from site, each tied to the drawing it concerns.">
        <NewQuery initial={!!q.new} preset={p ? { id: p.id, label: p.label, title: p.title } : null} site={a.role === "contractor"} />
      </PageHead>
      <TabLinks
        active={tab}
        tabs={[
          { key: "open", label: "Open", href: "/queries", count: c.open },
          ...(a.role === "contractor" ? [] : [{ key: "mine", label: "For me to answer", href: "/queries?tab=mine", count: c.mine }]),
          { key: "closed", label: "Closed", href: "/queries?tab=closed", count: c.all - c.open },
        ]}
      />
      {rows.length ? (
        <ul className="stagger grid gap-2.5">
          {rows.map(({ r, who, dn, code }) => {
            const late = r.dueDate && r.dueDate < today && !["accepted", "closed"].includes(r.status);
            return (
              <li key={r.id}>
                <Link href={`/queries/${r.id}`} className="grid items-center gap-x-6 gap-y-2.5 rounded-card bg-card p-4 transition-colors hover:bg-[#fffdf9] sm:px-5 lg:grid-cols-[minmax(0,1.6fr)_auto_200px_120px]">
                  <span className="min-w-0">
                    <span className="block font-semibold">{r.subject}</span>
                    <span className="block truncate text-[13px] text-muted">
                      {r.number}
                      {(dn ?? code) ? `, ${dn ?? code}` : ""}
                      {r.floor ? `, ${r.floor}` : ""}, raised {since(r.createdAt)} ago
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    <Badge tone={RFI_TONE[r.status]}>{RFI_LABEL[r.status]}</Badge>
                    {(r.priority === "critical" || r.priority === "high") && <Badge tone="overdue">{PRIORITY_LABEL[r.priority]}</Badge>}
                    {r.revisionRequired && <Badge>New revision asked</Badge>}
                  </span>
                  <span className="text-[13.5px]">
                    <Person name={who} size={26} />
                  </span>
                  <span className={cn("text-[13px] lg:text-right", late ? "font-medium text-overdue-ink" : "text-muted")}>{["accepted", "closed"].includes(r.status) ? "" : dueText(r.dueDate, today)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <Card>
          <Empty icon={MessageCircleQuestion} title={tab === "closed" ? "No closed query" : "No open query"}>
            {tab === "open" && "When something on site does not match the drawing, raise it here."}
          </Empty>
        </Card>
      )}
    </>
  );
}
