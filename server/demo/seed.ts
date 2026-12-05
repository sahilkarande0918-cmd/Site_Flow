import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { and, eq, lt, notLike, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import {
  approvals,
  auditEvents,
  comments,
  db,
  dependencies,
  files,
  handoffs,
  jobs,
  meetingEntries,
  meetings,
  notifications,
  organisations,
  projectMembers,
  projects,
  revisions,
  rfis,
  transmittalItems,
  transmittalRecipients,
  transmittals,
  type Tx,
  users,
  workItems,
  workPackages,
} from "@/server/db";
import { remindersFor } from "@/server/automation/schedule";
import { env } from "@/server/env";
import { refreshAgenda } from "@/server/meetings";
import { storage } from "@/server/storage";
import { DEFAULT_PREFS, DEFAULT_SETTINGS, type Role, type Status } from "@/lib/domain";
import { addDays, todayIn, weekdayOf, zoned } from "@/lib/time";
import { rng } from "./drawing";
import { demoFile, demoItems, type DemoItem, PACKAGES } from "./plan";

export const DEMO_PEOPLE: { role: Role; name: string; email: string }[] = [
  { role: "pm", name: "Rajesh Mehta", email: "rajesh@skyline.example" },
  { role: "architect", name: "Ananya Shah", email: "ananya@skyline.example" },
  { role: "structural", name: "Vikram Patil", email: "vikram@skyline.example" },
  { role: "mep", name: "Rohan Deshmukh", email: "rohan@skyline.example" },
  { role: "contractor", name: "Suresh Jadhav", email: "suresh@skyline.example" },
];
const TZ = "Asia/Kolkata";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let manifest: Record<string, { sha256: string; size: number }> | null = null;
const assets = () =>
  (manifest ??= JSON.parse(readFileSync(path.join(process.cwd(), "demo-assets", "manifest.json"), "utf8")) as Record<
    string,
    { sha256: string; size: number }
  >);

async function insertAll<T extends PgTable>(tx: Tx, table: T, rows: T["$inferInsert"][]) {
  for (let i = 0; i < rows.length; i += 400) await tx.insert(table).values(rows.slice(i, i + 400) as never);
}

export type DemoWorkspace = { orgId: string; projectId: string; people: Record<Role, string> };

/** Creates one isolated organisation with the full demo project. Everything is dated relative to now. */
export async function createDemoWorkspace(now = new Date()): Promise<DemoWorkspace> {
  const w = await createRecords(now);
  // The next meeting's agenda is written the same way the scheduler writes it, from the records just created.
  await db.transaction(async (tx) => {
    const [p] = await tx.select().from(projects).where(eq(projects.id, w.projectId));
    const [m] = await tx.select().from(meetings).where(and(eq(meetings.projectId, w.projectId), eq(meetings.status, "scheduled")));
    await refreshAgenda(tx, p!, m!);
  });
  return w;
}
function createRecords(now: Date): Promise<DemoWorkspace> {
  return db.transaction(async (tx) => {
    // Historic transmittals and locked revisions are written as finished records. See drizzle/0001_integrity.sql.
    await tx.execute(sql`set local siteflow.maintenance = 'on'`);
    const orgId = randomUUID();
    const projectId = randomUUID();
    await tx.insert(organisations).values({ id: orgId, name: "Skyline Developers", isDemo: true });
    const people = Object.fromEntries(DEMO_PEOPLE.map((p) => [p.role, randomUUID()])) as Record<Role, string>;
    await tx
      .insert(users)
      .values(DEMO_PEOPLE.map((p) => ({ id: people[p.role], orgId, name: p.name, email: p.email, prefs: DEFAULT_PREFS })));
    await tx.insert(projects).values({
      id: projectId,
      orgId,
      name: "Skyline Residences",
      code: "SKY",
      location: "Pune, Maharashtra",
      kind: "Residential construction",
      phase: "Superstructure",
      timezone: TZ,
      settings: DEFAULT_SETTINGS,
    });
    await tx
      .insert(projectMembers)
      .values(DEMO_PEOPLE.map((p, i) => ({ projectId, userId: people[p.role], orgId, role: p.role, createdAt: new Date(now.getTime() - 90 * DAY + i * 1000) })));
    await seedMainProject(tx, { orgId, projectId, people }, now);
    await seedSecondProject(tx, { orgId, people }, now);
    return { orgId, projectId, people };
  });
}

type Step = { action: string; to: Status; owner: string | null; actor: string; gap: number; rev?: number; reason?: string };

/** The realistic path an item took to reach its planned status. */
function history(i: DemoItem, p: Record<Role, string>, r: () => number): Step[] {
  const h = (a: number, b: number) => a + r() * (b - a);
  const maker = p[({ ARC: "architect", STR: "structural", MEP: "mep" } as const)[i.discipline]];
  const out: Step[] = [];
  const go = (action: string, to: Status, owner: string | null, actor: string, gap: number, rev?: number, reason?: string) => {
    out.push({ action, to, owner, actor, gap, rev, reason });
    return to === i.status;
  };
  if (go("create", "draft", p.pm, p.pm, 0)) return out;
  if (go("assign", "awaiting_ack", maker, p.pm, h(3, 40))) return out;
  if (go("acknowledge", "assigned", maker, maker, h(1, 34))) return out;
  if (i.template === "site_task") {
    if (go("start", "in_progress", maker, maker, h(4, 30))) return out;
    if (i.status === "waiting_info") go("request_info", "waiting_info", p.pm, maker, h(6, 40), undefined, "Need the latest site levels");
    else go("complete", "completed", null, maker, h(20, 90));
    return out;
  }
  let rev = 0;
  if (i.files < 0) {
    if (go("start", "in_progress", maker, maker, h(4, 30))) return out;
    go("request_info", "waiting_info", p.pm, maker, h(10, 40), undefined, "Final lift vendor drawing not received");
    return out;
  }
  if (go("upload_revision", "in_progress", maker, maker, h(20, 110), 0, "First submission")) return out;
  const round = (first: boolean) =>
    go("submit", first ? "awaiting_review" : "resubmitted", p.architect, maker, h(1, 8), rev) ||
    go("start_review", "under_review", p.architect, p.architect, h(5, 70), rev);
  if (round(true) && !(i.status === "under_review" && i.corrections > 0)) return out;
  for (let c = 0; c < i.corrections; c++) {
    if (go("request_changes", "changes_requested", maker, p.architect, h(2, 24), rev, NOTES[(c + i.title.length) % NOTES.length]) && rev === i.files) return out;
    rev++;
    go("upload_revision", "changes_requested", maker, maker, h(14, 72), rev, "Comments addressed");
    if (round(false)) return out;
  }
  const release = () => {
    if (go("approve", "awaiting_issue", p.pm, p.architect, h(1, 20), rev, "Coordinated with architectural layout")) return true;
    return go("issue", "issued", p.contractor, p.pm, h(2, 36), rev);
  };
  if (i.reissued) {
    release();
    go("start_execution", "execution", p.contractor, p.contractor, h(12, 60), rev);
    go("reopen", "awaiting_ack", maker, p.pm, h(60, 160), rev + 1, "Site opening does not match the issued drawing");
    go("acknowledge", "assigned", maker, maker, h(1, 12));
    rev++;
    go("upload_revision", "in_progress", maker, maker, h(14, 60), rev, "Opening adjusted to suit site");
    go("submit", "awaiting_review", p.architect, maker, h(1, 5), rev);
    go("start_review", "under_review", p.architect, p.architect, h(4, 30), rev);
  }
  if (release()) return out;
  if (go("start_execution", "execution", p.contractor, p.contractor, h(12, 60), rev)) return out;
  go("complete", "completed", null, p.contractor, h(90, 260), rev);
  return out;
}
const NOTES = [
  "Beam depth conflicts with the ceiling level in the corridor",
  "Partition position does not match the latest architectural plan",
  "Shaft opening is smaller than shown on the architectural plan",
  "Add levels and dimensions near grid C3",
];

async function seedMainProject(tx: Tx, w: DemoWorkspace, now: Date) {
  const { orgId, projectId, people: p } = w;
  const today = todayIn(TZ, now);
  const r = rng("history");
  const plan = demoItems();
  const base = { orgId, projectId };
  const pkgs = PACKAGES.map((x) => ({ id: randomUUID(), projectId, ...x }));
  await tx.insert(workPackages).values(pkgs);

  const rows = {
    items: [] as (typeof workItems.$inferInsert)[],
    files: [] as (typeof files.$inferInsert)[],
    revs: [] as (typeof revisions.$inferInsert)[],
    events: [] as (typeof auditEvents.$inferInsert)[],
    approvals: [] as (typeof approvals.$inferInsert)[],
    handoffs: [] as (typeof handoffs.$inferInsert)[],
    notes: [] as (typeof notifications.$inferInsert)[],
    jobs: [] as (typeof jobs.$inferInsert)[],
    comments: [] as (typeof comments.$inferInsert)[],
  };
  const issues: { at: Date; itemId: string; revId: string; label: string; acked: boolean; ackAt: Date }[] = [];
  const ids = new Map(plan.map((i) => [i.key, randomUUID()]));
  const released = new Map<string, string>();

  plan.forEach((i, n) => {
    const id = ids.get(i.key)!;
    const label = i.number ?? `WI-${String(n + 1).padStart(4, "0")}`;
    const maker = p[({ ARC: "architect", STR: "structural", MEP: "mep" } as const)[i.discipline]];
    const steps = history(i, p, r);
    // Anchor the last change of owner to the planned waiting time, then walk outwards from there.
    let k = steps.length - 1;
    while (k > 0 && steps[k]!.owner === steps[k - 1]!.owner && !["submit", "request_changes"].includes(steps[k]!.action)) k--;
    const at: number[] = [];
    at[k] = now.getTime() - i.waiting * DAY;
    for (let j = k + 1; j < steps.length; j++) at[j] = at[k]! + (i.waiting * DAY * (j - k) * 0.8) / (steps.length - k);
    for (let j = k - 1; j >= 0; j--) at[j] = at[j + 1]! - steps[j + 1]!.gap * HOUR;
    at.forEach((t, j) => (at[j] = officeHours(t, now)));
    const time = (j: number) => new Date(at[j]!);
    const last = steps.length - 1;

    const revIds = Array.from({ length: i.files + 1 }, () => randomUUID());
    const revRows = revIds.map((revId, number): typeof revisions.$inferInsert => {
      const name = demoFile(i.number!, number);
      const a = assets()[name];
      if (!a) throw new Error(`Missing ${name}. Run: npm run demo:assets`);
      const fileId = randomUUID();
      const up = steps.findIndex((s) => s.action === "upload_revision" && s.rev === number);
      const uploadedAt = time(up);
      rows.files.push({ ...base, id: fileId, workItemId: id, kind: "revision", name, ext: "pdf", size: a.size, sha256: a.sha256, storageKey: `demo/${name}`, status: "ready", uploadedById: maker, createdAt: uploadedAt });
      return { ...base, id: revId, workItemId: id, number, fileId, sha256: a.sha256, notes: steps[up]!.reason ?? "", uploadedById: maker, uploadedAt, status: "draft", createdAt: uploadedAt };
    });

    steps.forEach((s, j) => {
      const rev = s.rev === undefined ? undefined : revRows[s.rev];
      if (rev && s.action === "submit") Object.assign(rev, { status: "under_review", submittedAt: time(j) });
      if (rev && s.action === "request_changes") {
        Object.assign(rev, { status: "changes_requested", decidedAt: time(j) });
        rows.comments.push({ projectId, workItemId: id, revisionId: rev.id!, authorId: p.architect, body: s.reason!, page: 1, shape: { type: "rect", x: 0.3 + r() * 0.1, y: 0.56, w: 0.12, h: 0.16 }, createdAt: new Date(at[j]! - 20 * 60_000), resolvedAt: s.rev! < i.files ? time(j + 1) : null, resolvedById: s.rev! < i.files ? p.architect : null });
        if (s.rev! < i.files) rows.comments.push({ projectId, workItemId: id, revisionId: rev.id!, parentId: null, authorId: maker, body: "Corrected in the next revision.", page: 1, createdAt: time(j + 1), resolvedAt: time(j + 1), resolvedById: p.architect });
      }
      if (rev && s.action === "approve") {
        Object.assign(rev, { status: "approved", decidedAt: time(j), approvedAt: time(j), lockedAt: time(j), approvedById: p.architect, verifyToken: randomBytes(16).toString("hex"), checklist: [true, true, true, true, true] });
        rows.approvals.push({ revisionId: rev.id!, kind: "technical", userId: p.architect, remarks: s.reason, createdAt: time(j) });
      }
      if (rev && s.action === "issue") {
        const prev = released.get(id);
        if (prev) Object.assign(revRows.find((x) => x.id === prev)!, { status: "superseded", supersededAt: time(j) });
        Object.assign(rev, { status: "current", issuedAt: time(j) });
        released.set(id, rev.id!);
        issues.push({ at: time(j), itemId: id, revId: rev.id!, label: `${label} R${s.rev}`, acked: j < last || r() > 0.45, ackAt: new Date(Math.min(at[j + 1] ?? now.getTime() - HOUR, at[j]! + (2 + r() * 26) * HOUR)) });
      }
      rows.events.push({
        ...base,
        actorId: s.actor,
        action: s.action,
        resource: "work_item",
        resourceId: id,
        workItemId: id,
        revisionId: rev?.id ?? null,
        fromStatus: j ? steps[j - 1]!.to : null,
        toStatus: s.to,
        prevOwnerId: j ? steps[j - 1]!.owner : null,
        nextOwnerId: s.owner,
        dwellSeconds: j && steps[j - 1]!.to !== s.to ? Math.round((at[j]! - dwellStart(steps, at, j)) / 1000) : null,
        reason: s.reason ?? null,
        createdAt: time(j),
      });
      if (s.action === "assign" || s.action === "reopen") {
        const ack = steps.findIndex((x, m) => m > j && x.action === "acknowledge");
        rows.handoffs.push({ projectId, workItemId: id, revisionId: rev?.id ?? null, kind: "assignment", fromId: p.pm, toId: maker, note: s.reason ?? "", sentAt: time(j), acknowledgedAt: ack > 0 ? time(ack) : null });
      }
      const told = j && s.owner && s.owner !== steps[j - 1]!.owner && s.owner !== s.actor;
      if (told && now.getTime() - at[j]! < 12 * DAY) {
        const [group, type, title] = NOTE_FOR[s.action] ?? (["assignment", s.action, "is now with you"] as const);
        rows.notes.push({ projectId, userId: s.owner!, group, type, title: `${label} ${title}`, body: [i.title, s.reason].filter(Boolean).join(". "), link: `/drawings/${id}`, workItemId: id, dedupeKey: `${s.action}:${id}:${j}`, emailState: "none", readAt: now.getTime() - at[j]! > 2.5 * DAY ? new Date(at[j]! + 5 * HOUR) : null, createdAt: time(j) });
      }
    });

    const stageStart = new Date(dwellStart(steps, at, steps.length));
    const inReview = ["awaiting_review", "under_review", "resubmitted"].includes(i.status);
    const submitIdx = steps.findLastIndex((s) => s.action === "submit");
    const approveIdx = steps.findLastIndex((s) => s.action === "approve");
    const completed = i.status === "completed";
    if (i.shared && revIds.length) {
      const sharedAt = new Date(Math.min(now.getTime() - HOUR, at[steps.findIndex((s) => s.action === "upload_revision")]! + 6 * HOUR));
      for (const to of [p.structural, p.mep])
        rows.handoffs.push({ projectId, workItemId: id, revisionId: revIds[0]!, kind: "reference", fromId: p.architect, toId: to, note: "For your design coordination", sentAt: sharedAt, acknowledgedAt: i.key === "T1-L04-plan" && to === p.mep ? null : new Date(sharedAt.getTime() + 5 * HOUR) });
    }
    const row: typeof workItems.$inferInsert = {
      ...base,
      id,
      code: `WI-${String(n + 1).padStart(4, "0")}`,
      drawingNumber: i.number,
      title: i.title,
      tower: i.tower,
      floor: i.floor,
      discipline: i.discipline,
      service: i.service,
      workPackageId: pkgs.find((x) => x.code === i.pkg)!.id,
      drawingType: i.type,
      template: i.template,
      status: i.status,
      resumeStatus: i.status === "waiting_info" ? "in_progress" : null,
      priority: i.priority,
      assigneeId: maker,
      reviewerId: i.template === "site_task" ? null : p.architect,
      ownerId: steps[last]!.owner,
      ownerSince: time(k),
      stageSince: stageStart,
      startDate: todayIn(TZ, time(0)),
      dueDate: completed || approveIdx >= 0 ? todayIn(TZ, new Date((at[approveIdx] ?? at[last]!) + (r() - 0.25) * 4 * DAY)) : addDays(today, i.due),
      delayReason: i.delayReason ?? (i.status === "waiting_info" ? steps[last]!.reason : null),
      progress: completed ? 100 : i.status === "execution" ? Math.round(3 + r() * 14) * 5 : 0,
      latestRevision: i.files >= 0 ? i.files : null,
      releasedRevisionId: null, // set after revisions exist
      sharedForDesignAt: i.shared && revIds.length ? time(Math.max(0, steps.findIndex((s) => s.action === "upload_revision"))) : null,
      submittedAt: inReview ? time(submitIdx) : null,
      approvedAt: approveIdx >= 0 ? time(approveIdx) : null,
      completedAt: completed ? time(last) : null,
      version: steps.length,
      createdById: p.pm,
      createdAt: time(0),
      updatedAt: time(last),
    };
    rows.items.push(row);
    rows.revs.push(...revRows);

    // Reminders that would already have gone out are recorded as done, the rest wait for the scheduler.
    for (const j of remindersFor(row as typeof workItems.$inferSelect, DEFAULT_SETTINGS, TZ)) {
      const past = j.runAt.getTime() < now.getTime() - 8 * HOUR;
      rows.jobs.push({ projectId, workItemId: id, type: j.type, payload: j.payload ?? {}, idempotencyKey: j.key, runAt: j.runAt, status: past ? "done" : "pending", attempts: past ? 1 : 0, finishedAt: past ? j.runAt : null, result: past ? "Reminder created" : null, createdAt: stageStart });
      if (past)
        rows.notes.push({ projectId, userId: row.ownerId!, group: j.type === "ack" ? "acknowledgement" : "deadline", type: j.type, title: `${label}: ${{ ack: "please acknowledge", due: "deadline approaching", due_today: "due today", overdue: "overdue", review: "review waiting" }[j.type]}`, body: i.title, link: `/drawings/${id}`, workItemId: id, dedupeKey: j.key, automated: true, emailState: "none", readAt: j.runAt.getTime() < now.getTime() - 2 * DAY ? new Date(j.runAt.getTime() + 3 * HOUR) : null, createdAt: j.runAt });
    }
  });

  await insertAll(tx, workItems, rows.items);
  await insertAll(tx, dependencies, plan.flatMap((i) => i.dependsOn.map((d) => ({ workItemId: ids.get(i.key)!, dependsOnId: ids.get(d)!, projectId }))));
  await insertAll(tx, files, rows.files);
  await insertAll(tx, revisions, rows.revs);
  await tx.execute(sql`update work_items w set released_revision_id = r.id from drawing_revisions r where r.work_item_id = w.id and r.status = 'current' and w.project_id = ${projectId}`);
  await insertAll(tx, approvals, rows.approvals);
  await insertAll(tx, handoffs, rows.handoffs);
  await insertAll(tx, jobs, rows.jobs);
  await insertAll(tx, comments, rows.comments);

  // Transmittals in date order, so their numbers run in sequence.
  issues.sort((a, b) => a.at.getTime() - b.at.getTime());
  const trs = issues.map((x, n) => ({ ...x, id: randomUUID(), number: `TR-${String(n + 1).padStart(4, "0")}` }));
  await insertAll(tx, transmittals, trs.map((t) => ({ ...base, id: t.id, number: t.number, purpose: "For construction", issuedById: p.pm, issuedAt: t.at, verifyToken: randomBytes(16).toString("hex") })));
  await insertAll(tx, transmittalItems, trs.map((t) => ({ transmittalId: t.id, workItemId: t.itemId, revisionId: t.revId })));
  await insertAll(tx, transmittalRecipients, trs.map((t) => ({ transmittalId: t.id, userId: p.contractor, acknowledgedAt: t.acked ? t.ackAt : null })));
  for (const t of trs.filter((x) => x.acked)) {
    rows.events.push({ ...base, actorId: p.contractor, action: "acknowledge_issue", resource: "transmittal", resourceId: t.id, workItemId: t.itemId, revisionId: t.revId, dwellSeconds: Math.round((t.ackAt.getTime() - t.at.getTime()) / 1000), createdAt: t.ackAt });
  }
  await insertAll(tx, jobs, trs.filter((t) => !t.acked).map((t) => ({ projectId, type: "tr_ack", payload: { transmittalId: t.id, step: 2 }, idempotencyKey: `tr_ack:${t.id}:2`, runAt: new Date(Math.max(now.getTime() - HOUR, t.at.getTime() + 2 * DAY)) })));

  await seedQueries(tx, w, now, rows, plan, ids, released);
  await seedMeetings(tx, w, now, ids);
  await insertAll(tx, auditEvents, rows.events);
  await insertAll(tx, notifications, rows.notes);
  await tx.update(projects).set({ workItemSeq: plan.length, transmittalSeq: trs.length }).where(eq(projects.id, projectId));
}
/** Moves an instant into 9:00 to 19:00 of the same day, keeping the order, so the history reads like office work. */
function officeHours(t: number, now: Date): number {
  const start = zoned(todayIn(TZ, new Date(t)), "00:00", TZ).getTime();
  const moved = start + 9 * HOUR + ((t - start) / DAY) * 10 * HOUR;
  return moved < now.getTime() - 10 * 60_000 ? moved : t;
}
/** When the status held just before step j began. */
function dwellStart(steps: Step[], at: number[], j: number): number {
  let s = j - 1;
  while (s > 0 && steps[s - 1]!.to === steps[s]!.to) s--;
  return at[s]!;
}
const NOTE_FOR: Record<string, ["assignment" | "review" | "approval", string, string]> = {
  submit: ["review", "review_requested", "is ready for your review"],
  request_changes: ["review", "changes_requested", "needs correction"],
  approve: ["approval", "ready_to_issue", "is ready to issue"],
  issue: ["approval", "issued", "issued to you"],
};

type Rows = { events: (typeof auditEvents.$inferInsert)[]; notes: (typeof notifications.$inferInsert)[] };
async function seedQueries(tx: Tx, { orgId, projectId, people: p }: DemoWorkspace, now: Date, rows: Rows, plan: DemoItem[], ids: Map<string, string>, released: Map<string, string>) {
  const onSite = plan.filter((i) => ["issued", "execution"].includes(i.status) && i.discipline !== "ARC");
  const find = (d: string, n: number) => onSite.filter((i) => i.discipline === d)[n] ?? onSite[0]!;
  const today = todayIn(TZ, now);
  const list: { item: DemoItem; subject: string; text: string; status: "assigned" | "investigating" | "responded" | "closed" | "accepted"; age: number; due: number; priority: "normal" | "high" | "critical"; answer?: string }[] = [
    { item: find("STR", 0), subject: "Beam clashes with drain pipe route", text: "The 450 mm beam near grid C3 is in the path of the 110 mm drain. Please confirm the sleeve position before shuttering.", status: "investigating", age: 4, due: -1, priority: "critical" },
    { item: find("MEP", 0), subject: "Pipe slope not possible at corridor", text: "Available depth is 90 mm. The drawing needs 140 mm.", status: "assigned", age: 2, due: 1, priority: "high" },
    { item: find("STR", 1), subject: "Column offset of 40 mm found on site", text: "Starter bars at B2 are 40 mm off the grid line.", status: "responded", age: 6, due: 0, priority: "high", answer: "Offset is within the permitted correction. Crank the bars at 1 in 10 and record on the as-built." },
    { item: find("MEP", 1), subject: "Switch board position blocks door swing", text: "The board shown behind the bedroom door cannot be reached when the door is open.", status: "assigned", age: 1, due: 3, priority: "normal" },
    { item: find("STR", 2), subject: "Missing lap length for top bars", text: "The note refers to a schedule that is not on the sheet.", status: "closed", age: 16, due: -11, priority: "normal", answer: "Lap length is 50 times the bar diameter. Schedule added to the general notes." },
    { item: find("MEP", 2), subject: "Duct height at lift lobby", text: "Clear height falls below 2400 mm with the duct as drawn.", status: "closed", age: 22, due: -17, priority: "normal", answer: "Split into two ducts of 300 x 250. Marked on site with the MEP team." },
  ];
  list.sort((a, b) => b.age - a.age);
  for (const [n, q] of list.entries()) {
    const id = randomUUID();
    const who = q.item.discipline === "STR" ? p.structural : p.mep;
    const at = new Date(now.getTime() - q.age * DAY - 3 * HOUR);
    const answeredAt = new Date(at.getTime() + Math.min(q.age * 0.6, 3) * DAY);
    const number = `RFI-${String(n + 1).padStart(4, "0")}`;
    const closed = q.status === "closed";
    await tx.insert(rfis).values({ id, orgId, projectId, number, workItemId: ids.get(q.item.key)!, revisionId: released.get(ids.get(q.item.key)!) ?? null, subject: q.subject, description: q.text, location: `Tower ${q.item.tower}`, floor: q.item.floor, priority: q.priority, status: q.status, raisedById: p.contractor, assigneeId: who, dueDate: addDays(today, q.due), response: q.answer ?? null, respondedAt: q.answer ? answeredAt : null, resolution: closed ? q.answer! : null, closedAt: closed ? new Date(answeredAt.getTime() + 6 * HOUR) : null, createdAt: at });
    rows.events.push({ orgId, projectId, actorId: p.contractor, action: "raise_rfi", resource: "rfi", resourceId: id, workItemId: ids.get(q.item.key)!, after: { number, subject: q.subject }, createdAt: at });
    if (q.answer) {
      await tx.insert(comments).values({ projectId, rfiId: id, authorId: who, body: q.answer, createdAt: answeredAt });
      rows.events.push({ orgId, projectId, actorId: who, action: "rfi_respond", resource: "rfi", resourceId: id, workItemId: ids.get(q.item.key)!, reason: q.answer, createdAt: answeredAt });
    }
    if (!closed)
      for (const userId of [who, p.pm]) rows.notes.push({ projectId, userId, group: "rfi", type: "rfi_raised", title: `${number}: ${q.subject}`, body: q.text, link: `/queries/${id}`, dedupeKey: `rfi:${id}`, emailState: "none", createdAt: at });
  }
  await tx.update(projects).set({ rfiSeq: list.length }).where(eq(projects.id, projectId));
}

async function seedMeetings(tx: Tx, { orgId, projectId, people: p }: DemoWorkspace, now: Date, ids: Map<string, string>) {
  const today = todayIn(TZ, now);
  let next = addDays(today, 1);
  while (weekdayOf(next) !== DEFAULT_SETTINGS.meeting.weekday) next = addDays(next, 1);
  const at = (d: string) => zoned(d, DEFAULT_SETTINGS.meeting.time, TZ);
  const m = [-14, -7, 0].map((d, i) => ({ id: randomUUID(), day: addDays(next, d), n: i + 1 }));
  await tx.insert(meetings).values(
    m.map((x, i) => ({
      id: x.id,
      orgId,
      projectId,
      number: `MOM-000${x.n}`,
      title: "Weekly coordination meeting",
      scheduledAt: at(x.day),
      location: "Site office and video call",
      status: i < 2 ? ("completed" as const) : ("scheduled" as const),
      notes: [
        "Tower 1 first floor drawings are on site. Contractor asked for earlier notice of revised sheets. Architect to share fourth floor plans once furniture layout is fixed.",
        "Second floor slab layout is holding up MEP. Structural needs lift shaft opening sizes from the vendor. Contractor raised a beam and drain clash. Agreed that all new sheets carry the revision note.",
        "",
      ][i]!,
      createdAt: new Date(at(x.day).getTime() - 7 * DAY),
    })),
  );
  const entry = (meeting: number, kind: "decision" | "action", body: string, owner: string | null, due: number | null, done: boolean, key?: string) => ({
    projectId,
    meetingId: m[meeting]!.id,
    kind,
    body,
    ownerId: owner,
    dueDate: due === null ? null : addDays(today, due),
    doneAt: done ? new Date(now.getTime() - 3 * DAY) : null,
    workItemId: key ? ids.get(key)! : null,
    createdAt: at(m[meeting]!.day),
  });
  await tx.insert(meetingEntries).values([
    entry(0, "decision", "Only stamped controlled copies may be used on site", null, null, false),
    entry(0, "action", "Share Tower 1 fourth floor plan with Structural and MEP", p.architect, -5, true, "T1-L04-plan"),
    entry(0, "action", "Remove superseded prints from the site office", p.contractor, -6, true),
    entry(1, "decision", "Second floor slab layout has first priority for Structural", null, null, false, "T1-L02-slab"),
    entry(1, "action", "Get lift shaft opening sizes from the vendor", p.pm, -1, false, "T1-L02-slab"),
    entry(1, "action", "Submit second floor slab and beam layout", p.structural, 1, false, "T1-L02-slab"),
    entry(1, "action", "Check drain routes against beam layout on first floor", p.mep, 2, false),
  ]);
  await tx.update(projects).set({ meetingSeq: 3 }).where(eq(projects.id, projectId));
}

/** A smaller project without the MEP Engineer, to show the project selector and that access follows membership. */
async function seedSecondProject(tx: Tx, { orgId, people: p }: Pick<DemoWorkspace, "orgId" | "people">, now: Date) {
  const projectId = randomUUID();
  const today = todayIn(TZ, now);
  await tx.insert(projects).values({ id: projectId, orgId, name: "Riverside Business Park", code: "RBP", location: "Hinjawadi, Pune", kind: "Commercial construction", phase: "Design development", timezone: TZ, settings: DEFAULT_SETTINGS, workItemSeq: 6 });
  await tx.insert(projectMembers).values((["pm", "architect", "structural", "contractor"] as const).map((role) => ({ projectId, userId: p[role], orgId, role })));
  const pk = { id: randomUUID(), projectId, code: "ARC-P", name: "Plans and layouts", discipline: "ARC" as const };
  await tx.insert(workPackages).values([pk, { id: randomUUID(), projectId, code: "STR-F", name: "Foundations", discipline: "STR" }]);
  const list: [string, "ARC" | "STR", Status, number, number][] = [
    ["Site layout plan", "ARC", "in_progress", 3, 2],
    ["Block A ground floor plan", "ARC", "assigned", 6, 1],
    ["Block A typical office floor plan", "ARC", "draft", 14, 2],
    ["Block A foundation plan", "STR", "awaiting_ack", 9, 0.4],
    ["Block A column layout", "STR", "draft", 15, 2],
    ["Block A retaining wall details", "STR", "draft", 18, 2],
  ];
  for (const [n, [title, d, status, due, waiting]] of list.entries()) {
    const id = randomUUID();
    const maker = d === "ARC" ? p.architect : p.structural;
    const since = new Date(now.getTime() - waiting * DAY);
    const ownerId = status === "draft" ? p.pm : maker;
    const [row] = await tx
      .insert(workItems)
      .values({ id, orgId, projectId, code: `WI-000${n + 1}`, drawingNumber: `RBP-A-L00-${d}-000${n + 1}`, title, tower: "A", floor: "L00", discipline: d, drawingType: "Plan", template: d === "ARC" ? "architectural" : "structural", status, assigneeId: maker, reviewerId: p.architect, ownerId, ownerSince: since, stageSince: since, dueDate: addDays(today, due), workPackageId: d === "ARC" ? pk.id : null, createdById: p.pm, createdAt: since })
      .returning();
    await tx.insert(auditEvents).values({ orgId, projectId, actorId: p.pm, action: status === "draft" ? "create" : "assign", resource: "work_item", resourceId: id, workItemId: id, toStatus: status, nextOwnerId: ownerId, createdAt: since });
    if (status === "awaiting_ack") await tx.insert(handoffs).values({ projectId, workItemId: id, kind: "assignment", fromId: p.pm, toId: maker, sentAt: since });
    await insertAll(tx, jobs, remindersFor(row!, DEFAULT_SETTINGS, TZ).map((j) => ({ projectId, workItemId: id, type: j.type, payload: j.payload ?? {}, idempotencyKey: j.key, runAt: j.runAt })));
  }
}

// --- Removal. Both functions touch demo organisations only. ---

export async function deleteDemoWorkspace(orgId: string) {
  const keys = await db
    .select({ key: files.storageKey })
    .from(files)
    .innerJoin(organisations, and(eq(organisations.id, files.orgId), eq(organisations.isDemo, true)))
    .where(and(eq(files.orgId, orgId), notLike(files.storageKey, "demo/%")));
  await db.transaction(async (tx) => {
    await tx.execute(sql`set local siteflow.maintenance = 'on'`);
    const demo = sql`(select id from organisations where id = ${orgId} and is_demo)`;
    // Children first: these tables reference each other, so one cascade from the top would trip over itself.
    await tx.execute(sql`delete from rfis where org_id in ${demo}`);
    await tx.execute(sql`delete from drawing_revisions where org_id in ${demo}`);
    await tx.execute(sql`delete from projects where org_id in ${demo}`);
    await tx.delete(organisations).where(and(eq(organisations.id, orgId), eq(organisations.isDemo, true)));
  });
  for (const { key } of keys) await storage.remove(key).catch(() => {});
}
export async function deleteIdleDemoWorkspaces(now = new Date()) {
  const old = await db
    .select({ id: organisations.id })
    .from(organisations)
    .where(and(eq(organisations.isDemo, true), lt(organisations.lastSeenAt, new Date(now.getTime() - env.DEMO_TTL_HOURS * HOUR))))
    .limit(20);
  for (const o of old) await deleteDemoWorkspace(o.id);
  return old.length;
}
export async function touchWorkspace(orgId: string) {
  await db
    .update(organisations)
    .set({ lastSeenAt: new Date() })
    .where(and(eq(organisations.id, orgId), lt(organisations.lastSeenAt, new Date(Date.now() - 10 * 60_000))));
}
