import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { jobs, type Tx, type WorkItem } from "@/server/db";
import { IN_REVIEW, OPEN_DESIGN, type ProjectSettings } from "@/lib/domain";
import { addDays, nextWorkingDay, weekdayOf, zoned } from "@/lib/time";

export type NewJob = {
  type: string;
  key: string;
  runAt: Date;
  payload?: Record<string, string | number>;
};
const H = 3_600_000;
const previousWorkingDay = (d: string, s: ProjectSettings) => {
  let x = d;
  for (let i = 0; i < 31; i++) {
    if (s.workingDays.includes(weekdayOf(x)) && !s.holidays.includes(x)) return x;
    x = addDays(x, -1);
  }
  return d;
};

/** Pure: which reminders should exist for a work item in its present state. Tested directly. */
export function remindersFor(i: WorkItem, s: ProjectSettings, tz: string): NewJob[] {
  const out: NewJob[] = [];
  const morning = (d: string) => zoned(nextWorkingDay(d, s.workingDays, s.holidays), "09:00", tz);
  const stamp = i.ownerSince.getTime();
  if (i.status === "awaiting_ack") {
    for (const step of [1, 2])
      out.push({ type: "ack", key: `ack:${i.id}:${stamp}:${step}`, runAt: new Date(stamp + step * s.ackSlaHours * H), payload: { step } });
  }
  if (OPEN_DESIGN.includes(i.status) && i.status !== "draft" && i.dueDate) {
    const due = i.dueDate;
    const before = previousWorkingDay(addDays(due, -s.dueReminderDays), s);
    if (s.dueReminderDays > 0)
      out.push({ type: "due", key: `due:${i.id}:${due}`, runAt: zoned(before, "09:00", tz), payload: { due } });
    if (s.remindOnDueDate)
      out.push({ type: "due_today", key: `due0:${i.id}:${due}`, runAt: zoned(due, "09:00", tz), payload: { due } });
    for (const days of s.escalateAfterDays)
      out.push({ type: "overdue", key: `overdue:${i.id}:${due}:${days}`, runAt: morning(addDays(due, days)), payload: { due, days } });
  }
  if (IN_REVIEW.includes(i.status) && i.submittedAt) {
    const at = i.submittedAt.getTime();
    for (const step of [1, 2])
      out.push({ type: "review", key: `review:${i.id}:${at}:${step}`, runAt: new Date(at + step * s.reviewSlaHours * H), payload: { step } });
  }
  return out;
}

const ITEM_TYPES = ["ack", "due", "due_today", "overdue", "review"];

/** Cancels reminders that no longer apply and schedules the ones that do. Runs in the transition's transaction. */
export async function syncReminders(tx: Tx, i: WorkItem, s: ProjectSettings, tz: string) {
  const want = remindersFor(i, s, tz);
  const keys = want.map((w) => w.key);
  await tx
    .update(jobs)
    .set({ status: "cancelled", finishedAt: new Date(), result: "No longer needed" })
    .where(
      and(
        eq(jobs.workItemId, i.id),
        eq(jobs.status, "pending"),
        inArray(jobs.type, ITEM_TYPES),
        keys.length ? notInArray(jobs.idempotencyKey, keys) : undefined,
      ),
    );
  await enqueue(tx, i.projectId, want, i.id);
}

/** Adds jobs once per key. A cancelled job with the same key is revived; a finished one is never repeated. */
export async function enqueue(tx: Tx, projectId: string, list: NewJob[], workItemId?: string) {
  if (!list.length) return;
  await tx
    .insert(jobs)
    .values(
      list.map((w) => ({
        projectId,
        workItemId,
        type: w.type,
        payload: w.payload ?? {},
        idempotencyKey: w.key,
        runAt: w.runAt,
      })),
    )
    .onConflictDoUpdate({
      target: jobs.idempotencyKey,
      set: { status: "pending", runAt: sql`excluded.run_at`, finishedAt: null, result: null },
      setWhere: eq(jobs.status, "cancelled"),
    });
}

