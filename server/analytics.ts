import { sql } from "drizzle-orm";
import { db, type Project, type Tx } from "@/server/db";
import type { Baseline } from "@/lib/domain";

// Operational figures, calculated from the workflow history. A value is null when the period has no such event:
// the screens then say that there is not enough data yet instead of showing a made-up number.

export type Ops = {
  ackHours: number | null; // from sending an item or issue to its acknowledgement
  handoffHours: number | null; // from sending an item to work starting on it
  reviewHours: number | null; // from submission to the reviewer's decision
  approvalDays: number | null; // from first submission to final approval
  corrections: number;
  approvals: number;
  revisionCycles: number | null; // correction rounds per approved drawing
  issued: number;
  completed: number;
  followUps: number; // sent by a person
  reminders: number; // sent by the system
  reports: number;
  reportSeconds: number | null;
  rfisRaised: number;
  rfisClosed: number;
  overdueAtEnd: number;
};
type Reader = Pick<Tx, "execute">;

export async function operations(tx: Reader, projectId: string, from: Date, to: Date): Promise<Ops> {
  const { rows } = await tx.execute<Record<string, number | null>>(sql`
    with ev as (select * from audit_events where project_id = ${projectId} and created_at >= ${from} and created_at < ${to}),
    started as (
      select e.work_item_id, extract(epoch from e.created_at - (
        select max(s.created_at) from audit_events s where s.work_item_id = e.work_item_id and s.created_at < e.created_at and s.action in ('assign','reassign','reopen'))) as secs
      from ev e where e.from_status = 'assigned' and e.to_status = 'in_progress'),
    decided as (
      select extract(epoch from e.created_at - (
        select max(s.created_at) from audit_events s where s.work_item_id = e.work_item_id and s.action = 'submit' and s.created_at < e.created_at)) as secs
      from ev e where e.action in ('approve','request_changes')),
    approved as (
      select e.work_item_id, e.created_at,
        coalesce((select max(r.created_at) from audit_events r where r.work_item_id = e.work_item_id and r.action = 'reopen' and r.created_at < e.created_at), '-infinity') as cycle
      from ev e where e.action = 'approve' and e.to_status in ('final_locked','awaiting_issue')),
    cycles as (
      select extract(epoch from a.created_at - (select min(s.created_at) from audit_events s where s.work_item_id = a.work_item_id and s.action = 'submit' and s.created_at > a.cycle and s.created_at < a.created_at)) as secs,
        (select count(*) from audit_events c where c.work_item_id = a.work_item_id and c.action = 'request_changes' and c.created_at > a.cycle and c.created_at < a.created_at) as rounds
      from approved a)
    select
      (select (avg(dwell_seconds) / 3600)::float8 from ev where (action = 'acknowledge' and from_status = 'awaiting_ack') or action = 'acknowledge_issue') as "ackHours",
      (select (avg(secs) / 3600)::float8 from started) as "handoffHours",
      (select (avg(secs) / 3600)::float8 from decided) as "reviewHours",
      (select (avg(secs) / 86400)::float8 from cycles) as "approvalDays",
      (select avg(rounds)::float8 from cycles) as "revisionCycles",
      (select count(*)::int from ev where action = 'request_changes') as corrections,
      (select count(*)::int from approved) as approvals,
      (select count(*)::int from ev where action = 'issue') as issued,
      (select count(*)::int from ev where action = 'complete') as completed,
      (select count(*)::int from ev where action = 'follow_up') as "followUps",
      (select count(*)::int from notifications where project_id = ${projectId} and automated and created_at >= ${from} and created_at < ${to}) as reminders,
      (select count(*)::int from report_runs where project_id = ${projectId} and created_at >= ${from} and created_at < ${to}) as reports,
      (select (avg(duration_ms) / 1000)::float8 from report_runs where project_id = ${projectId} and created_at >= ${from} and created_at < ${to}) as "reportSeconds",
      (select count(*)::int from rfis where project_id = ${projectId} and created_at >= ${from} and created_at < ${to}) as "rfisRaised",
      (select count(*)::int from rfis where project_id = ${projectId} and closed_at >= ${from} and closed_at < ${to}) as "rfisClosed",
      (select count(*)::int from work_items w, projects p where p.id = ${projectId} and w.project_id = p.id and w.created_at < ${to}
        and w.due_date < (${to}::timestamptz at time zone p.timezone)::date and w.status <> 'cancelled'
        and (w.approved_at is null or w.approved_at >= ${to}) and (w.completed_at is null or w.completed_at >= ${to})) as "overdueAtEnd"`);
  return rows[0] as unknown as Ops;
}

export async function rfiAge(projectId: string): Promise<{ open: number; avgDays: number | null; oldestDays: number | null }> {
  const { rows } = await db.execute<{ open: number; avg: number | null; oldest: number | null }>(sql`
    select count(*)::int as open, (avg(extract(epoch from now() - created_at)) / 86400)::float8 as avg, (max(extract(epoch from now() - created_at)) / 86400)::float8 as oldest
    from rfis where project_id = ${projectId} and status not in ('accepted','closed')`);
  return { open: rows[0]!.open, avgDays: rows[0]!.avg, oldestDays: rows[0]!.oldest };
}

const DAY = 86_400_000;
export async function comparePeriods(p: Pick<Project, "id">, days: number, now = new Date()) {
  const mid = new Date(now.getTime() - days * DAY);
  const [current, previous] = await Promise.all([operations(db, p.id, mid, now), operations(db, p.id, new Date(mid.getTime() - days * DAY), mid)]);
  return { current, previous, from: mid, to: now };
}

/**
 * Administrative time, as an estimate with a visible formula. Each automated reminder stands for one manual follow-up
 * not made, each generated report for one not compiled by hand. Minutes come from the client, never from us.
 */
export function estimateHours(ops: Ops, b: Baseline | null): { hours: number; formula: string } | null {
  if (!b?.minutesPerFollowUp && !b?.minutesPerReport) return null;
  const f = b.minutesPerFollowUp ?? 0;
  const r = b.minutesPerReport ?? 0;
  return {
    hours: (ops.reminders * f + ops.reports * r) / 60,
    formula: `${ops.reminders} automatic reminders x ${f} min + ${ops.reports} generated reports x ${r} min, divided by 60`,
  };
}

/** Change against a reference in percent. Negative means lower. Null when either side is missing. */
export function change(now: number | null | undefined, before: number | null | undefined): number | null {
  if (now == null || before == null || before === 0) return null;
  return Math.round(((now - before) / before) * 100);
}
