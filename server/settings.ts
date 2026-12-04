import { and, count, eq, gte, inArray, sql, sum } from "drizzle-orm";
import { z } from "zod";
import { aiUsage, automationRuns, db, deliveries, files, jobs, organisations, projectMembers, projects, users, workItems, workPackages } from "@/server/db";
import { aiStatus, requestsToday } from "@/server/ai/provider";
import { audit } from "@/server/audit";
import type { Actor } from "@/server/auth/session";
import { sentToday } from "@/server/automation/run";
import { syncReminders } from "@/server/automation/schedule";
import { channels } from "@/server/email";
import { env } from "@/server/env";
import { AppError, conflict, notFound } from "@/server/errors";
import { DISCIPLINES, NOTIFICATION_GROUPS, OPEN_DESIGN, ROLES, TEMPLATE_KEYS } from "@/lib/domain";

const isTimezone = (tz: string) => {
  try {
    return !!new Intl.DateTimeFormat("en", { timeZone: tz });
  } catch {
    return false;
  }
};
const hour = z.number().int().min(0).max(23);
const weight = z.number().min(0).max(50);
const positive = z.number().min(0).max(100000).optional();
export const settingsInput = z.object({
  orgName: z.string().trim().min(2).max(120).optional(),
  // SVG is not accepted: it can carry scripts.
  logo: z.string().max(280_000, "Use a logo smaller than 200 KB").regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/, "Use a PNG or JPG logo").nullable().optional(),
  project: z
    .object({
      name: z.string().trim().min(2).max(120),
      location: z.string().trim().max(160),
      kind: z.string().trim().max(120),
      phase: z.string().trim().max(120),
      timezone: z.string().refine(isTimezone, "Unknown timezone"),
    })
    .partial()
    .optional(),
  settings: z
    .object({
      ackSlaHours: z.number().int().min(1).max(240),
      reviewSlaHours: z.number().int().min(1).max(480),
      dueReminderDays: z.number().int().min(0).max(30),
      remindOnDueDate: z.boolean(),
      escalateAfterDays: z.array(z.number().int().min(1).max(60)).max(6),
      workingDays: z.array(z.number().int().min(0).max(6)).min(1, "Choose at least one working day"),
      holidays: z.array(z.iso.date()).max(60),
      quietHours: z.object({ start: hour, end: hour }).nullable(),
      meeting: z.object({ weekday: z.number().int().min(0).max(6), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
      numberingFormat: z.string().trim().max(120).regex(/\{SEQ\d\}/, "The format needs a running number, for example {SEQ4}"),
      policies: z.partialRecord(z.enum(TEMPLATE_KEYS), z.object({ pmSignoff: z.boolean().optional(), extraApprovals: z.array(z.enum(["structural", "mep"])).optional() })),
      riskWeights: z.object({ overduePerDay: weight, perDependent: weight, reviewStage: weight, priority: weight, ackDelay: weight, dueSoon: weight, openRfi: weight }),
      weeklyReport: z.boolean(),
      dailyReport: z.boolean(),
      baseline: z.object({ source: z.string().trim().min(3, "Say where these figures come from").max(200), waitingDays: positive, approvalDays: positive, followUpsPerWeek: positive, overdueCount: positive, minutesPerFollowUp: positive, minutesPerReport: positive }).nullable(),
      allowAiDocumentText: z.boolean(),
    })
    .partial()
    .optional(),
});
export const updateSettings = (a: Actor, i: z.infer<typeof settingsInput>) =>
  db.transaction(async (tx) => {
    const [p] = await tx.select().from(projects).where(eq(projects.id, a.projectId)).for("update");
    if (i.orgName !== undefined || i.logo !== undefined) {
      await tx.update(organisations).set({ name: i.orgName ?? a.orgName, ...(i.logo === undefined ? {} : { logo: i.logo }) }).where(eq(organisations.id, a.orgId));
      await audit(tx, a, { action: "update_organisation", resource: "organisation", resourceId: a.orgId, before: { name: a.orgName }, after: { name: i.orgName ?? a.orgName, logo: i.logo === undefined ? "unchanged" : i.logo ? "replaced" : "removed" } });
    }
    if (!i.project && !i.settings) return;
    const settings = { ...p!.settings, ...i.settings };
    const timezone = i.project?.timezone ?? p!.timezone;
    await tx.update(projects).set({ ...i.project, settings }).where(eq(projects.id, a.projectId));
    const changed = Object.keys(i.settings ?? {}) as (keyof typeof settings)[];
    await audit(tx, a, { action: "update_project", resource: "project", resourceId: a.projectId, before: { ...Object.fromEntries(changed.map((k) => [k, p!.settings[k]])), ...(i.project ? { name: p!.name, timezone: p!.timezone, phase: p!.phase } : {}) }, after: { ...i.settings, ...i.project } });
    // Reminder rules apply to work already under way, not only to new items.
    if (timezone !== p!.timezone || changed.some((k) => ["ackSlaHours", "reviewSlaHours", "dueReminderDays", "remindOnDueDate", "escalateAfterDays", "workingDays", "holidays"].includes(k)))
      for (const item of await tx.select().from(workItems).where(and(eq(workItems.projectId, a.projectId), inArray(workItems.status, OPEN_DESIGN)))) await syncReminders(tx, item, settings, timezone);
  });

export const packageInput = z.object({ code: z.string().trim().min(1).max(20), name: z.string().trim().min(2).max(80), discipline: z.enum(DISCIPLINES) });
export const addPackage = (a: Actor, i: z.infer<typeof packageInput>) =>
  db.transaction(async (tx) => {
    const [p] = await tx.insert(workPackages).values({ ...i, projectId: a.projectId }).onConflictDoNothing().returning();
    if (!p) throw conflict("This package code already exists.");
    await audit(tx, a, { action: "add_package", resource: "work_package", resourceId: p.id, after: i });
  });
export const removePackage = (a: Actor, id: string) =>
  db.transaction(async (tx) => {
    const [used] = await tx.select({ n: count() }).from(workItems).where(eq(workItems.workPackageId, id));
    if (used!.n) throw conflict(`${used!.n} items use this package. Move them first.`);
    const [p] = await tx.delete(workPackages).where(and(eq(workPackages.id, id), eq(workPackages.projectId, a.projectId))).returning();
    if (!p) throw notFound("This package");
    await audit(tx, a, { action: "remove_package", resource: "work_package", resourceId: id, before: { code: p.code, name: p.name } });
  });

export const memberInput = z.object({ name: z.string().trim().min(2).max(80), email: z.email().max(160), role: z.enum(ROLES) });
/** Adds a person to the project, reusing their account if the organisation already knows the address. */
export const addMember = (a: Actor, i: z.infer<typeof memberInput>) =>
  db.transaction(async (tx) => {
    const email = i.email.toLowerCase();
    await tx.insert(users).values({ orgId: a.orgId, name: i.name, email, prefs: { email: "instant", muted: [] } }).onConflictDoNothing();
    const [u] = await tx.select().from(users).where(and(eq(users.orgId, a.orgId), eq(users.email, email)));
    const [m] = await tx.insert(projectMembers).values({ orgId: a.orgId, projectId: a.projectId, userId: u!.id, role: i.role }).onConflictDoNothing().returning();
    if (!m) throw conflict("This person is already a member of the project.");
    await audit(tx, a, { action: "add_member", resource: "member", resourceId: u!.id, after: { name: u!.name, role: i.role } });
  });
export const removeMember = (a: Actor, userId: string) =>
  db.transaction(async (tx) => {
    if (userId === a.userId) throw new AppError("You cannot remove yourself.");
    const [open] = await tx.select({ n: count() }).from(workItems).where(and(eq(workItems.projectId, a.projectId), eq(workItems.ownerId, userId), sql`${workItems.status} not in ('completed','cancelled')`));
    if (open!.n) throw conflict(`${open!.n} items are waiting for this person. Reassign them first.`);
    const [m] = await tx.delete(projectMembers).where(and(eq(projectMembers.projectId, a.projectId), eq(projectMembers.userId, userId))).returning();
    if (!m) throw notFound("This member");
    await audit(tx, a, { action: "remove_member", resource: "member", resourceId: userId, before: { role: m.role } });
  });
export const listMembers = (a: Actor) =>
  db
    .select({ id: users.id, name: users.name, email: users.email, role: projectMembers.role, open: sql<number>`(select count(*)::int from work_items w where w.project_id = ${a.projectId} and w.owner_id = ${users.id} and w.status not in ('completed','cancelled'))` })
    .from(projectMembers)
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .where(eq(projectMembers.projectId, a.projectId))
    .orderBy(projectMembers.createdAt);

export const prefsInput = z.object({ email: z.enum(["instant", "digest", "off"]), muted: z.array(z.enum(Object.keys(NOTIFICATION_GROUPS) as [keyof typeof NOTIFICATION_GROUPS])) });

/** Counts we can measure ourselves, and limits only where the owner configured one. Provider quotas are not guessed. */
export async function systemHealth(a: Actor) {
  const day = new Date(Date.now() - 86_400_000);
  const month = new Date(Date.now() - 30 * 86_400_000);
  const [dbSize, stored, mail, ai, aiToday, emailToday, jobCounts, lastRun] = await Promise.all([
    db.execute<{ n: number }>(sql`select pg_database_size(current_database())::bigint as n`),
    db.select({ n: count(), bytes: sum(files.size).mapWith(Number) }).from(files).where(and(eq(files.orgId, a.orgId), eq(files.status, "ready"), sql`${files.storageKey} not like 'demo/%'`)),
    db.select({ status: deliveries.status, n: count() }).from(deliveries).where(and(eq(deliveries.projectId, a.projectId), gte(deliveries.createdAt, month))).groupBy(deliveries.status),
    db.select({ outcome: aiUsage.outcome, n: count(), tokens: sql<number>`sum(${aiUsage.promptTokens} + ${aiUsage.completionTokens})::int` }).from(aiUsage).where(and(eq(aiUsage.projectId, a.projectId), gte(aiUsage.createdAt, month))).groupBy(aiUsage.outcome),
    requestsToday(),
    sentToday(),
    db.select({ status: jobs.status, n: count() }).from(jobs).where(eq(jobs.projectId, a.projectId)).groupBy(jobs.status),
    db.select().from(automationRuns).where(and(eq(automationRuns.trigger, "scheduler"), gte(automationRuns.startedAt, day))).orderBy(sql`started_at desc`).limit(1),
  ]);
  const s = aiStatus();
  return {
    database: { bytes: dbSize.rows[0]!.n },
    storage: { provider: env.STORAGE_PROVIDER === "s3" ? `S3 bucket ${env.S3_BUCKET}` : "Private folder on this server", files: stored[0]!.n, bytes: stored[0]!.bytes ?? 0 },
    email: { provider: channels.email.name === "brevo" ? "Brevo" : "Captured in the delivery log, nothing is sent", byStatus: mail, today: emailToday, limit: env.EMAIL_DAILY_LIMIT, real: channels.email.name === "brevo" },
    ai: { ...s, byOutcome: ai, today: aiToday, limit: env.AI_DAILY_LIMIT },
    sms: env.ENABLE_SMS ? "Simulation only, nothing is sent" : "Not connected",
    whatsapp: env.ENABLE_WHATSAPP ? "Simulation only, nothing is sent" : "Not connected",
    scheduler: { configured: !!env.CRON_SECRET, last: lastRun[0]?.startedAt ?? null },
    jobs: jobCounts,
    demo: env.DEMO_MODE,
  };
}
export type Health = Awaited<ReturnType<typeof systemHealth>>;
