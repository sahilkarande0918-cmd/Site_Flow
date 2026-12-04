import { and, eq, inArray, like } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { deliverEmails, runAutomation } from "@/server/automation/run";
import { remindersFor } from "@/server/automation/schedule";
import { db, deliveries, jobs, notifications, organisations, users, workItems } from "@/server/db";
import { channels } from "@/server/email";
import { createInput, createItems } from "@/server/items";
import { bulkUpdate } from "@/server/workflow";
import { DEFAULT_SETTINGS } from "@/lib/domain";
import { addDays, inQuietHours, nextWorkingDay, todayIn, zoned } from "@/lib/time";
import { act, item, makeWorld, type World } from "./helpers";

let w: World;
beforeAll(async () => {
  w = await makeWorld();
});
beforeEach(() => void vi.restoreAllMocks());
const make = async (dueDate: string, title = "Reminder test") =>
  (await createItems(w.as.pm, createInput.parse({ template: "structural", title, discipline: "STR", assigneeId: w.people.structural, dueDate })))[0]!.id;
const ofItem = (id: string) => db.select().from(jobs).where(eq(jobs.workItemId, id));
const notesFor = (id: string, type: string) => db.select().from(notifications).where(and(eq(notifications.workItemId, id), eq(notifications.type, type)));

describe("dates", () => {
  it("converts project time to UTC and skips holidays", () => {
    expect(zoned("2026-12-07", "09:00", "Asia/Kolkata").toISOString()).toBe("2026-12-07T03:30:00.000Z");
    expect(zoned("2026-07-01", "09:00", "Europe/London").toISOString()).toBe("2026-07-01T08:00:00.000Z");
    expect(nextWorkingDay("2026-12-06", [1, 2, 3, 4, 5, 6], ["2026-12-07"])).toBe("2026-12-08"); // Sunday, then a holiday
    expect([22, 3, 8, 12].map((h) => inQuietHours({ start: 21, end: 8 }, h))).toEqual([true, true, false, false]);
  });
});

describe("reminders", () => {
  it("schedules acknowledgement, deadline and overdue reminders on assignment (19)", async () => {
    const due = addDays(todayIn("Asia/Kolkata"), 30);
    const id = await make(due);
    const list = await ofItem(id);
    expect(list.map((j) => j.type).sort()).toEqual(["ack", "ack", "due", "due_today", "overdue", "overdue", "overdue"]);
    expect(list.every((j) => j.status === "pending")).toBe(true);
    const ack = list.filter((j) => j.type === "ack").map((j) => Math.round((j.runAt.getTime() - Date.now()) / 3_600_000)).sort((a, b) => a - b);
    expect(ack).toEqual([24, 48]);
  });
  it("moving the deadline replaces the deadline reminders", async () => {
    const id = await make(addDays(todayIn("Asia/Kolkata"), 30));
    const later = addDays(todayIn("Asia/Kolkata"), 60);
    await bulkUpdate(w.as.pm, { ids: [id], op: { type: "deadline", dueDate: later, reason: "" } });
    const list = await ofItem(id);
    expect(list.filter((j) => j.status === "cancelled")).toHaveLength(5);
    expect(list.filter((j) => j.status === "pending" && j.payload.due).every((j) => j.payload.due === later)).toBe(true);
  });
  it("sends an overdue reminder once, to the owner and the PM, however often the scheduler runs (20)", async () => {
    const id = await make(addDays(todayIn("Asia/Kolkata"), -2));
    await Promise.all([runAutomation({ trigger: "demo", projectId: w.projectId }), runAutomation({ trigger: "demo", projectId: w.projectId })]);
    await runAutomation({ trigger: "demo", projectId: w.projectId });
    const n = await notesFor(id, "overdue");
    expect(n.map((x) => x.userId).sort()).toEqual([w.people.pm, w.people.structural].sort());
    expect(n[0]!.body).toContain("2 days overdue");
  });
  it("cancels reminders when work moves on, and re-checks state before sending (21)", async () => {
    const id = await make(addDays(todayIn("Asia/Kolkata"), 30));
    await act(w.as.structural, id, "acknowledge");
    expect((await ofItem(id)).filter((j) => j.type === "ack").every((j) => j.status === "cancelled")).toBe(true);
    // Even if a stale job were still queued, it must not send.
    const other = await make(addDays(todayIn("Asia/Kolkata"), 30));
    await db.update(workItems).set({ status: "in_progress" }).where(eq(workItems.id, other));
    await db.update(jobs).set({ runAt: new Date(0) }).where(and(eq(jobs.workItemId, other), eq(jobs.type, "ack")));
    await runAutomation({ trigger: "demo", projectId: w.projectId });
    expect(await notesFor(other, "ack")).toHaveLength(0);
    expect((await ofItem(other)).filter((j) => j.type === "ack").map((j) => j.status)).toEqual(["skipped", "skipped"]);
  });
  it("finished items have no reminders", async () => {
    const i = await item(await make(addDays(todayIn("Asia/Kolkata"), -2)));
    for (const status of ["completed", "cancelled", "awaiting_issue", "on_hold", "draft"] as const)
      expect(remindersFor({ ...i, status }, DEFAULT_SETTINGS, "Asia/Kolkata"), status).toEqual([]);
  });
  it("a failing job is retried with growing delay and then marked failed", async () => {
    const [j] = await db.insert(jobs).values({ projectId: w.projectId, type: "no_such_type", idempotencyKey: "broken", runAt: new Date(0), maxAttempts: 2 }).returning();
    const state = async () => (await db.select().from(jobs).where(eq(jobs.id, j!.id)))[0]!;
    await runAutomation({ trigger: "demo", projectId: w.projectId });
    expect(await state()).toMatchObject({ status: "pending", attempts: 1 });
    expect((await state()).runAt.getTime()).toBeGreaterThan(Date.now());
    await db.update(jobs).set({ runAt: new Date(0) }).where(eq(jobs.id, j!.id));
    await runAutomation({ trigger: "demo", projectId: w.projectId });
    expect(await state()).toMatchObject({ status: "failed", attempts: 2 });
    expect((await state()).lastError).toContain("no_such_type");
  });
  it("a job abandoned by a crashed worker is picked up after its lease ends", async () => {
    const id = await make(addDays(todayIn("Asia/Kolkata"), 30));
    const [j] = (await ofItem(id)).filter((x) => x.type === "ack");
    await db.update(jobs).set({ status: "running", leaseUntil: new Date(0), attempts: 1 }).where(eq(jobs.id, j!.id));
    await runAutomation({ trigger: "demo", projectId: w.projectId });
    expect((await db.select().from(jobs).where(eq(jobs.id, j!.id)))[0]!.status).toBe("done");
  });
});

describe("email", () => {
  const pending = () => db.update(deliveries).set({ nextAttemptAt: new Date(0) }).where(eq(deliveries.status, "pending"));
  it("groups waiting notifications into one captured email per person", async () => {
    await runAutomation({ trigger: "demo", projectId: w.projectId });
    for (let i = 0; i < 3; i++) await make(addDays(todayIn("Asia/Kolkata"), 20 + i), `Grouped ${i}`);
    const out = await deliverEmails({ projectId: w.projectId, ignoreQuietHours: true });
    expect(out).toEqual({ sent: 1, failed: 0 });
    const [d] = await db.select().from(deliveries).where(and(eq(deliveries.userId, w.people.structural), like(deliveries.subject, "3 updates%")));
    expect(d).toMatchObject({ status: "captured", userId: w.people.structural });
    expect(d!.body).toContain("/drawings/");
    expect((await deliverEmails({ projectId: w.projectId, ignoreQuietHours: true })).sent).toBe(0);
  });
  it("retries a failed delivery and records every attempt (22)", async () => {
    // A real organisation with a real address goes through the configured provider, which we make fail once.
    await db.update(organisations).set({ isDemo: false }).where(eq(organisations.id, w.orgId));
    await db.update(users).set({ email: "someone@company.test" }).where(eq(users.id, w.people.structural));
    const send = vi.spyOn(channels.email, "send").mockRejectedValueOnce(new Error("Brevo 500: try later")).mockResolvedValue({ status: "sent", provider: "brevo", ref: "abc" });
    const id = await make(addDays(todayIn("Asia/Kolkata"), 40), "Delivery retry");
    expect(await deliverEmails({ projectId: w.projectId, ignoreQuietHours: true })).toEqual({ sent: 0, failed: 1 });
    const [n] = await notesFor(id, "assigned");
    const get = async () => (await db.select().from(deliveries).where(eq(deliveries.id, n!.deliveryId!)))[0]!;
    expect(await get()).toMatchObject({ status: "pending", attempts: 1, lastError: "Brevo 500: try later" });
    expect((await deliverEmails({ projectId: w.projectId, ignoreQuietHours: true })).sent).toBe(0); // not before its retry time
    await pending();
    await deliverEmails({ projectId: w.projectId, ignoreQuietHours: true });
    expect(await get()).toMatchObject({ status: "sent", attempts: 2, providerRef: "abc" });
    expect(send).toHaveBeenCalledTimes(2);
    await db.update(organisations).set({ isDemo: true }).where(eq(organisations.id, w.orgId));
  });
  it("never lets a demo workspace mail arbitrary people, even with Brevo configured", async () => {
    vi.resetModules();
    vi.stubEnv("EMAIL_PROVIDER", "brevo");
    vi.stubEnv("BREVO_API_KEY", "k");
    vi.stubEnv("EMAIL_FROM_ADDRESS", "from@company.test");
    const { emailRoute } = await import("@/server/email");
    expect(emailRoute(true, "victim@company.test").provider.name).toBe("console");
    expect(emailRoute(false, "rajesh@skyline.example").provider.name).toBe("console");
    expect(emailRoute(false, "staff@company.test").provider.name).toBe("brevo");
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  it("respects muted groups and digest mode", async () => {
    await db.update(users).set({ prefs: { email: "digest", muted: [] } }).where(eq(users.id, w.people.structural));
    const a = await make(addDays(todayIn("Asia/Kolkata"), 41));
    await db.update(users).set({ prefs: { email: "instant", muted: ["assignment"] } }).where(eq(users.id, w.people.structural));
    const b = await make(addDays(todayIn("Asia/Kolkata"), 42));
    const states = await db.select({ s: notifications.emailState, id: notifications.workItemId }).from(notifications).where(inArray(notifications.workItemId, [a, b]));
    expect(states.find((x) => x.id === a)!.s).toBe("digest");
    expect(states.find((x) => x.id === b)!.s).toBe("none");
  });
});
