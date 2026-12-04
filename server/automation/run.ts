import { and, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { aiCache, automationRuns, db, deliveries, handoffs, type Job, jobs, meetings, notifications, organisations, type Project, projects, transmittalItems, transmittalRecipients, transmittals, type Tx, users, workItems } from "@/server/db";
import { audit } from "@/server/audit";
import { deleteIdleDemoWorkspaces } from "@/server/demo/seed";
import { emailRoute } from "@/server/email";
import { env } from "@/server/env";
import { removeStaleUploads } from "@/server/files";
import { refreshAgenda } from "@/server/meetings";
import { membersByRole, notify } from "@/server/notify";
import { clearExpiredLimits } from "@/server/rate-limit";
import { summaryText } from "@/server/summary";
import { itemLabel, itemLink } from "@/server/workflow";
import { addDays, dueText, fmtDate, fmtDateTime, hourIn, inQuietHours, plural, since, todayIn, weekdayOf, zoned } from "@/lib/time";
import { enqueue, type NewJob, remindersFor } from "./schedule";

// The external scheduler only says "go". What is due, whether it still applies, retries and history all live here
// and in PostgreSQL, so missed or repeated calls never lose or duplicate a reminder.

const BATCH = 50;
const LEASE_MS = 2 * 60_000;
const backoff = (attempt: number) => Math.min(6 * 3_600_000, 2 ** attempt * 60_000);
type Outcome = { status: "done" | "skipped"; result: string };
type Handler = (tx: Tx, job: Job, project: Project, now: Date) => Promise<Outcome>;
const skipped = (result: string): Outcome => ({ status: "skipped", result });
const told = (n: number): Outcome => ({ status: "done", result: n ? `${plural(n, "notification")} created` : "Already notified" });

/** Reminders tied to a work item. The state is checked again at the moment of sending. */
const itemReminder: Handler = async (tx, job, project, now) => {
  const [i] = await tx.select().from(workItems).where(eq(workItems.id, job.workItemId!));
  if (!i || !remindersFor(i, project.settings, project.timezone).some((r) => r.key === job.idempotencyKey))
    return skipped("No longer needed, the item has moved on");
  const today = todayIn(project.timezone, now);
  if (job.type === "due" && i.dueDate! <= today) return skipped("The deadline has already arrived");
  const label = itemLabel(i);
  const pms = await membersByRole(tx, i.projectId, "pm");
  const [owner] = await tx.select({ name: users.name }).from(users).where(eq(users.id, i.ownerId!));
  const { rows } = await tx.execute<{ n: number }>(sql`select count(*)::int as n from work_item_dependencies where depends_on_id = ${i.id}`);
  const blocks = rows[0]!.n && !i.releasedRevisionId && !i.sharedForDesignAt ? ` ${plural(rows[0]!.n, "other drawing")} ${rows[0]!.n === 1 ? "waits" : "wait"} for it.` : "";
  const held = since(i.ownerSince, now);
  const second = Number(job.payload.step ?? 1) > 1;
  const text = {
    ack: { title: `Please acknowledge ${label}`, body: `${i.title}. Sent to you ${held} ago.${blocks}` },
    due: { title: `${label} is due on ${fmtDate(i.dueDate)}`, body: `${i.title}.${blocks}` },
    due_today: { title: `${label} is due today`, body: `${i.title}.${blocks}` },
    overdue: { title: `${label} is overdue`, body: `${i.title}. ${dueText(i.dueDate, today)}.${blocks}` },
    review: { title: `${label} is waiting for your review`, body: `${i.title}. Submitted ${since(i.submittedAt ?? i.ownerSince, now)} ago.${blocks}` },
  }[job.type]!;
  const base = { projectId: i.projectId, link: itemLink(i.id), workItemId: i.id, automated: true, type: job.type, group: job.type === "ack" ? ("acknowledgement" as const) : job.type === "review" ? ("review" as const) : ("deadline" as const) };
  let n = await notify(tx, { ...base, ...text, to: [i.ownerId], key: job.idempotencyKey });
  if (job.type === "overdue" || second)
    n += await notify(tx, {
      ...base,
      to: pms.filter((p) => p !== i.ownerId),
      title: `${label} ${job.type === "ack" ? "is still not acknowledged" : job.type === "review" ? "is waiting for review" : "is overdue"}`,
      body: `With ${owner?.name ?? "nobody"} for ${held}. ${dueText(i.dueDate, today)}.${blocks}`,
      key: `${job.idempotencyKey}:pm`,
    });
  return told(n);
};

const HANDLERS: Record<string, Handler> = {
  ack: itemReminder,
  due: itemReminder,
  due_today: itemReminder,
  overdue: itemReminder,
  review: itemReminder,
  async ref_ack(tx, job) {
    const [h] = await tx
      .select({ h: handoffs, i: workItems })
      .from(handoffs)
      .innerJoin(workItems, eq(workItems.id, handoffs.workItemId))
      .where(eq(handoffs.id, String(job.payload.handoffId)));
    if (!h || h.h.acknowledgedAt || h.h.cancelledAt) return skipped("Already acknowledged");
    return told(await notify(tx, { projectId: job.projectId, to: [h.h.toId], group: "acknowledgement", type: "ref_ack", title: `Please acknowledge the reference ${itemLabel(h.i)}`, body: h.i.title, link: itemLink(h.i.id), workItemId: h.i.id, key: job.idempotencyKey, automated: true }));
  },
  async tr_ack(tx, job) {
    const id = String(job.payload.transmittalId);
    const open = await tx.select({ userId: transmittalRecipients.userId, name: users.name }).from(transmittalRecipients).innerJoin(users, eq(users.id, transmittalRecipients.userId)).where(and(eq(transmittalRecipients.transmittalId, id), isNull(transmittalRecipients.acknowledgedAt)));
    if (!open.length) return skipped("Already acknowledged");
    const [t] = await tx.select().from(transmittals).where(eq(transmittals.id, id));
    const [c] = await tx.select({ n: sql<number>`count(*)::int` }).from(transmittalItems).where(eq(transmittalItems.transmittalId, id));
    const base = { projectId: job.projectId, group: "acknowledgement" as const, type: "tr_ack", link: `/transmittals/${id}`, automated: true };
    let n = await notify(tx, { ...base, to: open.map((o) => o.userId), title: `Please acknowledge ${t!.number}`, body: `${plural(c!.n, "controlled drawing")} issued ${since(t!.issuedAt)} ago.`, key: job.idempotencyKey });
    if (Number(job.payload.step) > 1)
      n += await notify(tx, { ...base, to: [t!.issuedById], title: `${t!.number} is still not acknowledged`, body: `Waiting for ${open.map((o) => o.name).join(", ")}.`, key: `${job.idempotencyKey}:issuer` });
    return told(n);
  },
  async agenda(tx, job, project) {
    const [m] = await tx.select().from(meetings).where(eq(meetings.id, String(job.payload.meetingId)));
    if (!m || m.status !== "scheduled") return skipped("The meeting is no longer scheduled");
    const items = await refreshAgenda(tx, project, m);
    const people = await membersByRole(tx, project.id, "pm", "architect", "structural", "mep", "contractor");
    return told(await notify(tx, { projectId: project.id, to: people, group: "meeting", type: "meeting", title: `${m.title}: ${fmtDateTime(m.scheduledAt, project.timezone)}`, body: items ? `The agenda is ready with ${plural(items, "point")}.` : "The agenda is ready.", link: `/meetings/${m.id}`, key: job.idempotencyKey, automated: true }));
  },
  async project_summary(tx, job, project, now) {
    const weekly = job.payload.period === "weekly";
    if (weekly ? !project.settings.weeklyReport : !project.settings.dailyReport) return skipped("Switched off in project settings");
    return told(await notify(tx, { projectId: project.id, to: await membersByRole(tx, project.id, "pm"), group: "meeting", type: "project_summary", title: `${weekly ? "Weekly" : "Daily"} summary: ${project.name}`, body: await summaryText(tx, project, weekly ? 7 : 1, now), link: `/reports?type=${weekly ? "weekly" : "daily"}`, key: job.idempotencyKey, automated: true }));
  },
  async digest(tx, job, project) {
    const rows = await tx.select().from(notifications).where(and(eq(notifications.projectId, project.id), eq(notifications.emailState, "digest"))).for("update");
    if (!rows.length) return skipped("Nothing to include");
    return { status: "done", result: `${plural(await queueEmails(tx, project, rows), "digest email")} queued` };
  },
};

/** Standing jobs, created once per day or week whatever the scheduler's rhythm. */
function recurringJobs(p: Project, upcoming: { id: string; scheduledAt: Date }[], now: Date): NewJob[] {
  const s = p.settings;
  const today = todayIn(p.timezone, now);
  const out: NewJob[] = [];
  for (const d of [today, addDays(today, 1)]) {
    out.push({ type: "digest", key: `digest:${p.id}:${d}`, runAt: zoned(d, "08:30", p.timezone) });
    if (!s.workingDays.includes(weekdayOf(d)) || s.holidays.includes(d)) continue;
    if (s.dailyReport) out.push({ type: "project_summary", key: `daily:${p.id}:${d}`, runAt: zoned(d, "18:30", p.timezone), payload: { period: "daily" } });
    if (s.weeklyReport && weekdayOf(d) === s.meeting.weekday) out.push({ type: "project_summary", key: `weekly:${p.id}:${d}`, runAt: zoned(d, "08:00", p.timezone), payload: { period: "weekly" } });
  }
  for (const m of upcoming) out.push({ type: "agenda", key: `agenda:${m.id}:${m.scheduledAt.getTime()}`, runAt: new Date(m.scheduledAt.getTime() - 24 * 3_600_000), payload: { meetingId: m.id } });
  // A standing job whose moment passed long ago (server was off) is not worth sending late.
  return out.filter((j) => j.type === "agenda" || j.runAt.getTime() > now.getTime() - 6 * 3_600_000);
}

type RunOptions = { trigger: "scheduler" | "demo"; projectId?: string; aheadHours?: number; limit?: number };
export async function runAutomation(o: RunOptions) {
  const now = new Date();
  const [run] = await db.insert(automationRuns).values({ trigger: o.trigger, projectId: o.projectId ?? null }).returning();
  const stats = { due: 0, done: 0, skipped: 0, failed: 0, emails: 0, emailFailures: 0 };
  const scope = o.projectId ? eq(projects.id, o.projectId) : undefined;
  const all = new Map((await db.select().from(projects).where(scope)).map((p) => [p.id, p]));
  if (!all.size) return stats;

  const soon = await db.select({ id: meetings.id, projectId: meetings.projectId, scheduledAt: meetings.scheduledAt }).from(meetings).where(and(eq(meetings.status, "scheduled"), gte(meetings.scheduledAt, now), inArray(meetings.projectId, [...all.keys()])));
  for (const p of all.values()) await db.transaction((tx) => enqueue(tx, p.id, recurringJobs(p, soon.filter((m) => m.projectId === p.id), now)));

  // The demo button may look ahead so reminders can be shown without waiting for real deadlines.
  const horizon = new Date(now.getTime() + (o.aheadHours ?? 0) * 3_600_000);
  const limit = o.limit ?? 1000;
  while (stats.due < limit) {
    const batch = await claim(horizon, o.projectId);
    if (!batch.length) break;
    stats.due += batch.length;
    for (const job of batch) stats[await runJob(job, all.get(job.projectId), horizon)]++;
  }
  const sent = await deliverEmails({ projectId: o.projectId, ignoreQuietHours: o.trigger === "demo" });
  stats.emails = sent.sent;
  stats.emailFailures = sent.failed;
  if (o.trigger === "scheduler") {
    await clearExpiredLimits();
    await db.delete(aiCache).where(lt(aiCache.expiresAt, now));
    await removeStaleUploads();
    if (env.DEMO_MODE) await deleteIdleDemoWorkspaces(now);
  }
  await db.update(automationRuns).set({ finishedAt: new Date(), stats }).where(eq(automationRuns.id, run!.id));
  return stats;
}

/** Takes due jobs for this worker. SKIP LOCKED plus a lease means two schedulers never run the same job. */
async function claim(until: Date, projectId?: string): Promise<Job[]> {
  const now = new Date();
  return db
    .update(jobs)
    .set({ status: "running", leaseUntil: new Date(now.getTime() + LEASE_MS), attempts: sql`${jobs.attempts} + 1` })
    .where(
      inArray(
        jobs.id,
        db
          .select({ id: jobs.id })
          .from(jobs)
          .where(
            and(
              projectId ? eq(jobs.projectId, projectId) : undefined,
              or(and(eq(jobs.status, "pending"), lte(jobs.runAt, until)), and(eq(jobs.status, "running"), lt(jobs.leaseUntil, now))),
            ),
          )
          .orderBy(jobs.runAt)
          .limit(BATCH)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning();
}

async function runJob(job: Job, project: Project | undefined, horizon: Date): Promise<"done" | "skipped" | "failed"> {
  try {
    const handler = HANDLERS[job.type];
    if (!handler || !project) throw new Error(`Unknown job type ${job.type}`);
    const at = job.runAt > new Date() ? new Date(Math.min(job.runAt.getTime(), horizon.getTime())) : new Date();
    // The notification and the job's completion commit together: neither can exist without the other.
    return await db.transaction(async (tx) => {
      const out = await handler(tx, job, project, at);
      const [mine] = await tx
        .update(jobs)
        .set({ status: out.status, result: out.result, finishedAt: new Date(), leaseUntil: null, lastError: null })
        .where(and(eq(jobs.id, job.id), eq(jobs.status, "running"), eq(jobs.attempts, job.attempts)))
        .returning({ id: jobs.id });
      if (!mine) throw new Error("Lease lost to another worker");
      return out.status;
    });
  } catch (e) {
    const dead = job.attempts >= job.maxAttempts;
    await db
      .update(jobs)
      .set({
        status: dead ? "failed" : "pending",
        runAt: dead ? job.runAt : new Date(Date.now() + backoff(job.attempts)),
        lastError: String(e instanceof Error ? e.message : e).slice(0, 500),
        leaseUntil: null,
        finishedAt: dead ? new Date() : null,
      })
      .where(and(eq(jobs.id, job.id), eq(jobs.attempts, job.attempts)));
    return "failed";
  }
}

// --- Email outbox ---

type Pending = typeof notifications.$inferSelect;
/** One message per person however many notifications are waiting. */
async function queueEmails(tx: Tx, project: Project, rows: Pending[]): Promise<number> {
  const people = new Map((await tx.select().from(users).where(inArray(users.id, [...new Set(rows.map((r) => r.userId))]))).map((u) => [u.id, u]));
  let n = 0;
  for (const [userId, u] of people) {
    const mine = rows.filter((r) => r.userId === userId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const show = mine.slice(0, 15);
    const text = [
      `Hello ${u.name.split(" ")[0]},`,
      ...show.map((m) => [m.title, m.body, env.APP_URL + m.link].filter(Boolean).join("\n")),
      ...(mine.length > show.length ? [`and ${mine.length - show.length} more. See all:\n${env.APP_URL}/notifications`] : []),
      `${project.name}`,
    ].join("\n\n");
    const [d] = await tx
      .insert(deliveries)
      .values({ projectId: project.id, userId, channel: "email", recipient: u.email, subject: mine.length === 1 ? mine[0]!.title : `${mine.length} updates on ${project.name}`, body: text })
      .returning({ id: deliveries.id });
    await tx.update(notifications).set({ emailState: "queued", deliveryId: d!.id }).where(inArray(notifications.id, mine.map((m) => m.id)));
    n++;
  }
  return n;
}

export async function deliverEmails(o: { projectId?: string; ignoreQuietHours?: boolean } = {}) {
  const now = new Date();
  const waiting = await db.selectDistinct({ id: notifications.projectId }).from(notifications).where(and(eq(notifications.emailState, "pending"), o.projectId ? eq(notifications.projectId, o.projectId) : undefined));
  for (const { id } of waiting)
    await db.transaction(async (tx) => {
      const [p] = await tx.select().from(projects).where(eq(projects.id, id));
      if (!p || (!o.ignoreQuietHours && inQuietHours(p.settings.quietHours, hourIn(p.timezone, now)))) return;
      const rows = await tx.select().from(notifications).where(and(eq(notifications.projectId, id), eq(notifications.emailState, "pending"))).limit(500).for("update", { skipLocked: true });
      if (rows.length) await queueEmails(tx, p, rows);
    });

  const out = { sent: 0, failed: 0 };
  for (let i = 0; i < 200; i++) {
    const [d] = await db
      .update(deliveries)
      .set({ status: "sending", attempts: sql`${deliveries.attempts} + 1`, nextAttemptAt: new Date(Date.now() + LEASE_MS) })
      .where(
        inArray(
          deliveries.id,
          db.select({ id: deliveries.id }).from(deliveries).where(and(inArray(deliveries.status, ["pending", "sending"]), lte(deliveries.nextAttemptAt, new Date()), o.projectId ? eq(deliveries.projectId, o.projectId) : undefined)).orderBy(deliveries.nextAttemptAt).limit(1).for("update", { skipLocked: true }),
        ),
      )
      .returning();
    if (!d) break;
    const [who] = await db.select({ name: users.name, demo: organisations.isDemo }).from(users).innerJoin(organisations, eq(organisations.id, users.orgId)).where(eq(users.id, d.userId));
    const route = emailRoute(who!.demo, d.recipient);
    if (route.provider.name !== "console" && (await sentToday()) >= env.EMAIL_DAILY_LIMIT) {
      await db.update(deliveries).set({ status: "pending", attempts: d.attempts - 1, nextAttemptAt: new Date(Date.now() + 6 * 3_600_000), lastError: "Daily email limit reached, will retry later" }).where(eq(deliveries.id, d.id));
      break;
    }
    try {
      const r = await route.provider.send({ to: route.to, toName: who!.name, subject: d.subject, text: d.body });
      await db.update(deliveries).set({ status: r.status, provider: r.provider, providerRef: r.ref, sentAt: new Date(), lastError: null }).where(eq(deliveries.id, d.id));
      out.sent++;
    } catch (e) {
      const dead = d.attempts >= 5;
      await db.update(deliveries).set({ status: dead ? "failed" : "pending", provider: route.provider.name, nextAttemptAt: new Date(Date.now() + backoff(d.attempts + 1)), lastError: String(e instanceof Error ? e.message : e).slice(0, 500) }).where(eq(deliveries.id, d.id));
      out.failed++;
    }
  }
  return out;
}
export async function sentToday(): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(deliveries).where(and(eq(deliveries.status, "sent"), gte(deliveries.sentAt, new Date(Date.now() - 24 * 3_600_000))));
  return r!.n;
}

/** Puts a failed job or delivery back in the queue, with a record of who did it. */
export const retryFailed = (actor: { orgId: string; projectId: string; userId: string }, kind: "job" | "delivery", id: string) =>
  db.transaction(async (tx) => {
    const again =
      kind === "job"
        ? await tx.update(jobs).set({ status: "pending", attempts: 0, runAt: new Date(), finishedAt: null }).where(and(eq(jobs.id, id), eq(jobs.projectId, actor.projectId), eq(jobs.status, "failed"))).returning({ id: jobs.id })
        : await tx.update(deliveries).set({ status: "pending", attempts: 0, nextAttemptAt: new Date() }).where(and(eq(deliveries.id, id), eq(deliveries.projectId, actor.projectId), eq(deliveries.status, "failed"))).returning({ id: deliveries.id });
    if (again.length) await audit(tx, actor, { action: `retry_${kind}`, resource: kind, resourceId: id });
    return again.length > 0;
  });
