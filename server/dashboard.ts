import { sql } from "drizzle-orm";
import { db, workItems } from "@/server/db";
import type { Actor } from "@/server/auth/session";
import { visibleItems } from "@/server/permissions";
import { blockedSql, isInReview, isOpenDesign, overdueSql, registerQuery, type RegisterQuery, registerWhere, selectItems, unackSql } from "@/server/register";
import { visibleRfis } from "@/server/rfis";
import type { Discipline, Role } from "@/lib/domain";
import { addDays, todayIn } from "@/lib/time";

// Every figure is one aggregate over rows this person may see. Nothing on a dashboard is typed in by hand.

const APPROVED = sql`(${workItems.approvedAt} is not null and ${workItems.template} <> 'site_task')`;

export async function metrics(a: Actor) {
  const today = todayIn(a.tz);
  const { rows } = await db.execute<{
    items: number;
    drawings: number;
    approved: number;
    in_review: number;
    overdue: number;
    overdue_drawings: number;
    blocked: number;
    unack: number;
    awaiting_ack: number;
    completed: number;
    corrections: number;
    to_issue: number;
    waiting_days: number | null;
    open_rfis: number;
    next_due: string | null;
  }>(sql`
    select count(*)::int as items,
      count(*) filter (where ${workItems.drawingNumber} is not null)::int as drawings,
      count(*) filter (where ${APPROVED})::int as approved,
      count(*) filter (where ${isInReview})::int as in_review,
      count(*) filter (where ${overdueSql(today)})::int as overdue,
      count(*) filter (where ${overdueSql(today)} and ${workItems.drawingNumber} is not null)::int as overdue_drawings,
      count(*) filter (where ${blockedSql})::int as blocked,
      count(*) filter (where ${unackSql(a.settings.ackSlaHours)})::int as unack,
      count(*) filter (where ${workItems.status} = 'awaiting_ack')::int as awaiting_ack,
      count(*) filter (where ${workItems.status} = 'completed')::int as completed,
      count(*) filter (where ${workItems.status} = 'changes_requested')::int as corrections,
      count(*) filter (where ${workItems.status} in ('final_locked','awaiting_issue'))::int as to_issue,
      (avg(extract(epoch from now() - ${workItems.ownerSince})) filter (where ${isOpenDesign} and ${workItems.status} <> 'draft') / 86400)::float8 as waiting_days,
      (select count(*)::int from rfis where ${visibleRfis(a)} and rfis.status not in ('closed','accepted')) as open_rfis,
      min(${workItems.dueDate}) filter (where ${isOpenDesign} and ${workItems.dueDate} >= ${today})::text as next_due
    from ${workItems} where ${visibleItems(a)}`);
  const m = rows[0]!;
  return {
    items: m.items,
    drawings: m.drawings,
    approved: m.approved,
    inReview: m.in_review,
    remaining: m.drawings - m.approved - m.in_review,
    overdue: m.overdue,
    overdueDrawings: m.overdue_drawings,
    blocked: m.blocked,
    unacknowledged: m.unack,
    awaitingAck: m.awaiting_ack,
    completed: m.completed,
    corrections: m.corrections,
    toIssue: m.to_issue,
    waitingDays: m.waiting_days,
    openRfis: m.open_rfis,
    nextDue: m.next_due,
  };
}
export type Metrics = Awaited<ReturnType<typeof metrics>>;

/** Open work by the team that must act now. */
export async function workload(a: Actor) {
  const { rows } = await db.execute<{ role: Role; open: number; overdue: number; waiting_days: number }>(sql`
    select m.role, count(*)::int as open,
      count(*) filter (where ${overdueSql(todayIn(a.tz))})::int as overdue,
      coalesce(avg(extract(epoch from now() - ${workItems.ownerSince})) filter (where ${isOpenDesign}) / 86400, 0)::float8 as waiting_days
    from ${workItems} join project_members m on m.project_id = ${workItems.projectId} and m.user_id = ${workItems.ownerId}
    where ${visibleItems(a)} and ${workItems.status} not in ('completed','cancelled','draft')
    group by m.role`);
  return (["architect", "structural", "mep", "contractor", "pm"] as Role[]).map(
    (role) => rows.find((r) => r.role === role) ?? { role, open: 0, overdue: 0, waiting_days: 0 },
  );
}

export async function byDiscipline(a: Actor) {
  const { rows } = await db.execute<{ discipline: Discipline; service: string | null; drawings: number; approved: number; open: number; overdue: number }>(sql`
    select ${workItems.discipline} as discipline, ${workItems.service} as service, count(*)::int as drawings,
      count(*) filter (where ${APPROVED})::int as approved,
      count(*) filter (where ${isOpenDesign})::int as open,
      count(*) filter (where ${overdueSql(todayIn(a.tz))})::int as overdue
    from ${workItems} where ${visibleItems(a)} and ${workItems.drawingNumber} is not null
    group by 1, 2`);
  return rows;
}

/** Weekly counts for the last eight weeks, read from the history and from dates on the items themselves. */
export async function trends(a: Actor, weeks = 8) {
  const today = todayIn(a.tz);
  const { rows } = await db.execute<{
    week: string;
    submitted: number;
    approved: number;
    issued: number;
    total: number;
    overdue: number;
    in_review: number;
  }>(sql`
    with w as (select (${today}::date - 7 * g) as until from generate_series(0, ${weeks - 1}) g),
    items as materialized (select ${workItems.id}, ${workItems.createdAt}, ${workItems.dueDate}, ${workItems.approvedAt}, ${workItems.completedAt}, ${workItems.drawingNumber}
      from ${workItems} where ${visibleItems(a)}),
    ev as materialized (select e.action, (e.created_at at time zone ${a.tz})::date as day from audit_events e
      where e.project_id = ${a.projectId} and e.action in ('submit','approve','issue','request_changes') and e.work_item_id in (select id from items))
    select w.until::text as week,
      (select count(*)::int from ev where action = 'submit' and day > w.until - 7 and day <= w.until) as submitted,
      (select count(*)::int from ev where action = 'approve' and day > w.until - 7 and day <= w.until) as approved,
      (select count(*)::int from ev where action = 'issue' and day > w.until - 7 and day <= w.until) as issued,
      (select count(*)::int from items i where i.drawing_number is not null and (i.created_at at time zone ${a.tz})::date <= w.until) as total,
      (select count(*)::int from items i where (i.created_at at time zone ${a.tz})::date <= w.until and i.due_date < w.until
         and (i.approved_at is null or (i.approved_at at time zone ${a.tz})::date > w.until)
         and (i.completed_at is null or (i.completed_at at time zone ${a.tz})::date > w.until)) as overdue,
      greatest(0, (select count(*) filter (where action = 'submit') - count(*) filter (where action in ('approve','request_changes')) from ev where day <= w.until))::int as in_review
    from w order by w.until`);
  return rows;
}
export type Trend = Awaited<ReturnType<typeof trends>>;

const q = (o: Partial<Record<keyof RegisterQuery, unknown>>) => registerQuery.parse(o);
export const pickItems = (a: Actor, filter: Parameters<typeof q>[0], limit = 6) => {
  const query = q(filter);
  return selectItems(a, registerWhere(a, query), ORDER[query.sort] ?? ORDER.due!, limit);
};
const ORDER: Record<string, ReturnType<typeof sql>[]> = {
  due: [sql`${workItems.dueDate} asc nulls last`, sql`${workItems.id}`],
  waiting: [sql`${workItems.ownerSince} asc`, sql`${workItems.id}`],
  updated: [sql`${workItems.updatedAt} desc`, sql`${workItems.id}`],
};
export const upcoming = (a: Actor, limit = 6) =>
  selectItems(
    a,
    sql`${visibleItems(a)} and ${isOpenDesign} and ${workItems.status} <> 'draft' and ${workItems.dueDate} between ${todayIn(a.tz)} and ${addDays(todayIn(a.tz), 14)}`,
    ORDER.due!,
    limit,
  );

/** References shared with this person, newest first. */
export async function myReferences(a: Actor, limit = 6) {
  const { rows } = await db.execute<{ handoff_id: string; id: string; label: string; title: string; revision: number | null; from_name: string; sent_at: string; acknowledged_at: string | null; note: string }>(sql`
    select h.id as handoff_id, ${workItems.id} as id, coalesce(${workItems.drawingNumber}, ${workItems.code}) as label, ${workItems.title} as title,
      r.number as revision, u.name as from_name, h.sent_at, h.acknowledged_at, h.note
    from handoffs h join ${workItems} on ${workItems.id} = h.work_item_id left join drawing_revisions r on r.id = h.revision_id left join users u on u.id = h.from_id
    where h.kind = 'reference' and h.to_id = ${a.userId} and h.cancelled_at is null and ${visibleItems(a)}
    order by (h.acknowledged_at is null) desc, h.sent_at desc limit ${limit}`);
  return rows;
}

/** Handoffs and issues nobody has confirmed yet, for the people who sent them. */
export async function pendingReceipts(a: Actor, limit = 8, discipline?: Discipline) {
  const only = discipline ?? null;
  const { rows } = await db.execute<{ kind: string; link: string; label: string; person: string; sent_at: string }>(sql`
    select * from (
      select h.kind, '/drawings/' || ${workItems.id} as link, coalesce(${workItems.drawingNumber}, ${workItems.code}) as label, u.name as person, h.sent_at
      from handoffs h join ${workItems} on ${workItems.id} = h.work_item_id join users u on u.id = h.to_id
      where h.acknowledged_at is null and h.cancelled_at is null and ${visibleItems(a)} and ${workItems.discipline} = coalesce(${only}, ${workItems.discipline})
      union all
      select 'issue', '/transmittals/' || t.id, t.number, u.name, t.issued_at
      from transmittals t join transmittal_recipients tr on tr.transmittal_id = t.id join users u on u.id = tr.user_id
      where tr.acknowledged_at is null and t.project_id = ${a.projectId} and ${a.role === "pm" || a.role === "architect"}
        and (${only}::text is null or exists (select 1 from transmittal_items ti join work_items w on w.id = ti.work_item_id where ti.transmittal_id = t.id and w.discipline = ${only}))
    ) x order by sent_at limit ${limit}`);
  return rows;
}
