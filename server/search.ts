import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { comments, db, files, rfis, transmittals, workItems } from "@/server/db";
import type { Actor } from "@/server/auth/session";
import { ownDiscipline, visibleItems } from "@/server/permissions";
import { escapeLike, selectItems } from "@/server/register";
import { visibleRfis } from "@/server/rfis";
import { visibleTransmittals } from "@/server/transmittals";
import { RFI_LABEL, STATUS_LABEL } from "@/lib/domain";
import { fmtDate } from "@/lib/time";

export type Hit = { group: "Drawings" | "Files" | "Site queries" | "Transmittals" | "Review comments"; label: string; detail: string; link: string };

/** Searches everything this person may open, using the trigram indexes. */
export async function globalSearch(a: Actor, query: string): Promise<Hit[]> {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  const like = `%${escapeLike(q)}%`;
  const d = ownDiscipline(a.role);
  const site = a.role === "contractor";
  const text = sql`(coalesce(${workItems.drawingNumber}, '') || ' ' || ${workItems.code} || ' ' || ${workItems.title})`;
  const own = d ? or(eq(workItems.discipline, d), eq(workItems.assigneeId, a.userId)) : undefined;
  const [items, names, queries, sent, notes] = await Promise.all([
    selectItems(a, sql`${visibleItems(a)} and ${text} ilike ${like}`, [sql`(${workItems.drawingNumber} ilike ${like}) desc nulls last`, asc(workItems.code)], 8),
    site
      ? []
      : db
          .select({ name: files.name, id: workItems.id, dn: workItems.drawingNumber, code: workItems.code })
          .from(files)
          .innerJoin(workItems, eq(workItems.id, files.workItemId))
          .where(and(visibleItems(a), own, ilike(files.name, like), eq(files.status, "ready"), sql`${files.kind} <> 'controlled'`))
          .limit(5),
    db.select().from(rfis).where(and(visibleRfis(a), or(ilike(rfis.number, like), ilike(rfis.subject, like), ilike(rfis.description, like)))).orderBy(desc(rfis.createdAt)).limit(5),
    db.select().from(transmittals).where(and(visibleTransmittals(a), or(ilike(transmittals.number, like), ilike(transmittals.notes, like)))).orderBy(desc(transmittals.issuedAt)).limit(5),
    site
      ? []
      : db
          .select({ body: comments.body, id: workItems.id, dn: workItems.drawingNumber, code: workItems.code })
          .from(comments)
          .innerJoin(workItems, eq(workItems.id, comments.workItemId))
          .where(and(visibleItems(a), own, ilike(comments.body, like)))
          .orderBy(desc(comments.createdAt))
          .limit(4),
  ]);
  return [
    ...items.map((i): Hit => ({ group: "Drawings", label: i.label, detail: `${i.title}. ${STATUS_LABEL[i.status]}`, link: `/drawings/${i.id}` })),
    ...names.map((f): Hit => ({ group: "Files", label: f.name, detail: f.dn ?? f.code, link: `/drawings/${f.id}` })),
    ...queries.map((r): Hit => ({ group: "Site queries", label: r.number, detail: `${r.subject}. ${RFI_LABEL[r.status]}`, link: `/queries/${r.id}` })),
    ...sent.map((t): Hit => ({ group: "Transmittals", label: t.number, detail: `${t.purpose}, ${fmtDate(t.issuedAt, a.tz)}`, link: `/transmittals/${t.id}` })),
    ...notes.map((c): Hit => ({ group: "Review comments", label: c.dn ?? c.code, detail: c.body.slice(0, 120), link: `/drawings/${c.id}/review` })),
  ];
}
