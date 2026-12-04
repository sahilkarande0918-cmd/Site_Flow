import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { type AgendaSection, db, type Meeting, meetingEntries, meetings, type Project, projects, rfis, type Tx, users, workItems } from "@/server/db";
import { audit } from "@/server/audit";
import type { Actor } from "@/server/auth/session";
import { pickItems, upcoming } from "@/server/dashboard";
import { conflict, forbidden, notFound } from "@/server/errors";
import { bottlenecks } from "@/server/insights";
import { notify } from "@/server/notify";
import { visibleItems } from "@/server/permissions";
import { type ItemRow, selectItems } from "@/server/register";
import { systemReader } from "@/server/summary";
import { nextNumber, numbered } from "@/server/transmittals";
import { assertMember, itemLink } from "@/server/workflow";
import { RFI_LABEL } from "@/lib/domain";
import { dueText, fmtDate, since, todayIn, zoned } from "@/lib/time";

// --- Agenda: prepared from live project data, then free for the PM to edit ---

export async function buildAgenda(a: Actor, before: Date, now = new Date()): Promise<AgendaSection[]> {
  const today = todayIn(a.tz, now);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const line = (i: ItemRow, extra: string) => ({ text: `${i.label} ${i.title}: ${extra}`, link: itemLink(i.id) });
  const [done, overdue, review, toIssue, waiting, blockers, queries, next, actions] = await Promise.all([
    selectItems(a, sql`${visibleItems(a)} and (${workItems.approvedAt} >= ${weekAgo} or ${workItems.completedAt} >= ${weekAgo})`, [desc(workItems.updatedAt)], 12),
    pickItems(a, { flag: "overdue" }, 12),
    pickItems(a, { flag: "review", sort: "waiting" }, 12),
    pickItems(a, { status: "final_locked,awaiting_issue", sort: "waiting" }, 12),
    pickItems(a, { status: "waiting_info,changes_requested,awaiting_ack", sort: "waiting" }, 12),
    bottlenecks(a, 6, now),
    db
      .select({ id: rfis.id, number: rfis.number, subject: rfis.subject, status: rfis.status, dueDate: rfis.dueDate, who: users.name })
      .from(rfis)
      .leftJoin(users, eq(users.id, rfis.assigneeId))
      .where(and(eq(rfis.projectId, a.projectId), sql`${rfis.status} not in ('accepted','closed')`))
      .orderBy(asc(rfis.dueDate))
      .limit(15),
    upcoming(a, 12),
    db
      .select({ id: meetingEntries.id, body: meetingEntries.body, dueDate: meetingEntries.dueDate, who: users.name, meetingId: meetingEntries.meetingId })
      .from(meetingEntries)
      .innerJoin(meetings, eq(meetings.id, meetingEntries.meetingId))
      .leftJoin(users, eq(users.id, meetingEntries.ownerId))
      .where(and(eq(meetingEntries.projectId, a.projectId), eq(meetingEntries.kind, "action"), isNull(meetingEntries.doneAt), lt(meetings.scheduledAt, before)))
      .orderBy(asc(meetingEntries.dueDate))
      .limit(20),
  ]);
  const decisions = blockers.filter((b) => b.direct.length || b.level === "critical");
  const sections: AgendaSection[] = [
    { key: "actions", title: "Actions from earlier meetings", items: actions.map((x) => ({ text: `${x.body} (${x.who ?? "no owner"}${x.dueDate ? `, ${dueText(x.dueDate, today).toLowerCase()}` : ""})`, link: `/meetings/${x.meetingId}` })) },
    { key: "decisions", title: "Decisions needed", items: decisions.map((b) => ({ text: `${b.explanation} ${b.delayReason ? `Reason given: ${b.delayReason}.` : ""}`.trim(), link: itemLink(b.id) })) },
    { key: "overdue", title: "Overdue", items: overdue.map((i) => line(i, `${dueText(i.dueDate, today).toLowerCase()}, with ${i.owner ?? "nobody"}`)) },
    { key: "rfis", title: "Open site queries", items: queries.map((q) => ({ text: `${q.number} ${q.subject}: ${RFI_LABEL[q.status].toLowerCase()}${q.who ? `, with ${q.who}` : ""}`, link: `/queries/${q.id}` })) },
    { key: "review", title: "Waiting for review or approval", items: review.map((i) => line(i, `with ${i.owner ?? "nobody"} for ${since(i.ownerSince, now)}`)) },
    { key: "issue", title: "Approved, ready to issue to site", items: toIssue.map((i) => line(i, i.next)) },
    { key: "pending", title: "Waiting for a person to act", items: waiting.map((i) => line(i, `${i.next.toLowerCase()}, ${i.owner ?? "nobody"}`)) },
    { key: "done", title: "Approved or completed in the last 7 days", items: done.map((i) => line(i, i.status === "completed" ? "completed on site" : `approved ${fmtDate(i.approvedAt, a.tz)}`)) },
    { key: "upcoming", title: "Deadlines in the next 2 weeks", items: next.map((i) => line(i, `due ${fmtDate(i.dueDate)}, ${i.owner ?? "nobody"}`)) },
  ];
  return sections.filter((s) => s.items.length);
}

/** Rebuilds the agenda unless the PM has edited it. Returns the number of points. */
export async function refreshAgenda(tx: Tx, project: Project, m: Meeting): Promise<number> {
  const agenda = m.agendaEdited ? m.agenda : await buildAgenda(systemReader(project), m.scheduledAt);
  if (!m.agendaEdited) await tx.update(meetings).set({ agenda, agendaAt: new Date() }).where(eq(meetings.id, m.id));
  return agenda.reduce((n, s) => n + s.items.length, 0);
}

// --- Meetings ---

const managesMeetings = (a: Actor) => {
  if (a.role !== "pm") throw forbidden("Meetings are managed by the Project Manager.");
};
export const meetingInput = z.object({
  title: z.string().trim().min(3).max(160),
  date: z.iso.date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time"),
  location: z.string().trim().max(200).default(""),
});
export const createMeeting = (a: Actor, i: z.infer<typeof meetingInput>) =>
  db.transaction(async (tx) => {
    managesMeetings(a);
    const scheduledAt = zoned(i.date, i.time, a.tz);
    const [m] = await tx
      .insert(meetings)
      .values({ orgId: a.orgId, projectId: a.projectId, number: numbered("MOM", await nextNumber(tx, a.projectId, "meetingSeq")), title: i.title, scheduledAt, location: i.location })
      .returning();
    const [p] = await tx.select().from(projects).where(eq(projects.id, a.projectId));
    await refreshAgenda(tx, p!, m!);
    await audit(tx, a, { action: "schedule_meeting", resource: "meeting", resourceId: m!.id, after: { title: i.title, scheduledAt } });
    return { id: m!.id };
  });

const agendaSchema = z
  .array(
    z.object({
      key: z.string().max(40),
      title: z.string().trim().min(1).max(120),
      items: z.array(z.object({ text: z.string().trim().min(1).max(600), link: z.string().regex(/^\/[\w/-]*$/).max(120).optional() })).max(60),
    }),
  )
  .max(20);
export const meetingPatch = z.object({
  notes: z.string().max(20000).optional(),
  status: z.enum(["scheduled", "completed", "cancelled"]).optional(),
  agenda: agendaSchema.optional(),
  rebuildAgenda: z.literal(true).optional(),
});
export const updateMeeting = (a: Actor, id: string, i: z.infer<typeof meetingPatch>) =>
  db.transaction(async (tx) => {
    managesMeetings(a);
    const m = await lockMeeting(tx, a, id);
    if (i.rebuildAgenda) {
      const [p] = await tx.select().from(projects).where(eq(projects.id, a.projectId));
      await refreshAgenda(tx, p!, { ...m, agendaEdited: false });
      await tx.update(meetings).set({ agendaEdited: false }).where(eq(meetings.id, id));
    } else
      await tx
        .update(meetings)
        .set({ notes: i.notes ?? m.notes, status: i.status ?? m.status, agenda: i.agenda ?? m.agenda, agendaEdited: i.agenda ? true : m.agendaEdited })
        .where(eq(meetings.id, id));
    await audit(tx, a, { action: "update_meeting", resource: "meeting", resourceId: id, before: { status: m.status }, after: { changed: Object.keys(i), status: i.status ?? m.status } });
  });
async function lockMeeting(tx: Tx, a: Actor, id: string) {
  const [m] = await tx
    .select()
    .from(meetings)
    .where(and(eq(meetings.id, id), eq(meetings.projectId, a.projectId)))
    .for("update");
  if (!m) throw notFound("This meeting");
  return m;
}

export const entryInput = z.object({
  kind: z.enum(["decision", "action"]),
  body: z.string().trim().min(3, "Write the decision or action").max(1000),
  ownerId: z.uuid().nullish(),
  dueDate: z.iso.date().nullish(),
  workItemId: z.uuid().nullish(),
  rfiId: z.uuid().nullish(),
});
export const addEntries = (a: Actor, meetingId: string, list: z.infer<typeof entryInput>[]) =>
  db.transaction(async (tx) => {
    managesMeetings(a);
    const m = await lockMeeting(tx, a, meetingId);
    if (m.status === "cancelled") throw conflict("This meeting was cancelled.");
    for (const i of list) {
      if (i.ownerId) await assertMember(tx, a.projectId, i.ownerId);
      if (i.workItemId) {
        const [w] = await tx.select({ id: workItems.id }).from(workItems).where(and(eq(workItems.id, i.workItemId), visibleItems(a)));
        if (!w) throw notFound("The linked drawing");
      }
      if (i.rfiId) {
        const [r] = await tx.select({ id: rfis.id }).from(rfis).where(and(eq(rfis.id, i.rfiId), eq(rfis.projectId, a.projectId)));
        if (!r) throw notFound("The linked query");
      }
      const [e] = await tx.insert(meetingEntries).values({ ...i, projectId: a.projectId, meetingId }).returning();
      await audit(tx, a, { action: `add_${i.kind}`, resource: "meeting", resourceId: meetingId, workItemId: i.workItemId, after: { body: i.body, ownerId: i.ownerId, dueDate: i.dueDate } });
      if (i.kind === "action" && i.ownerId && i.ownerId !== a.userId)
        await notify(tx, { projectId: a.projectId, to: [i.ownerId], group: "meeting", type: "action_item", title: `Action for you from ${m.number}`, body: `${i.body}${i.dueDate ? `. Due ${fmtDate(i.dueDate)}` : ""}`, link: `/meetings/${meetingId}`, workItemId: i.workItemId, key: `action:${e!.id}` });
    }
  });
/** The PM can complete any action; its owner can complete their own. */
export const setEntryDone = (a: Actor, entryId: string, done: boolean) =>
  db.transaction(async (tx) => {
    const [e] = await tx
      .select()
      .from(meetingEntries)
      .where(and(eq(meetingEntries.id, entryId), eq(meetingEntries.projectId, a.projectId), eq(meetingEntries.kind, "action")))
      .for("update");
    if (!e) throw notFound("This action");
    if (a.role !== "pm" && e.ownerId !== a.userId) throw forbidden("Only the owner or the Project Manager can change this action.");
    await tx.update(meetingEntries).set({ doneAt: done ? new Date() : null }).where(eq(meetingEntries.id, entryId));
    await audit(tx, a, { action: done ? "complete_action" : "reopen_action", resource: "meeting", resourceId: e.meetingId, after: { body: e.body } });
  });

/** Contractors see when a meeting is and the actions given to them, not internal agenda, notes or decisions. */
export async function listMeetings(a: Actor) {
  return db
    .select({
      id: meetings.id,
      number: meetings.number,
      title: meetings.title,
      scheduledAt: meetings.scheduledAt,
      location: meetings.location,
      status: meetings.status,
      actions: sql<number>`(select count(*)::int from meeting_entries e where e.meeting_id = ${meetings.id} and e.kind = 'action' ${a.role === "contractor" ? sql`and e.owner_id = ${a.userId}` : sql``})`,
      open: sql<number>`(select count(*)::int from meeting_entries e where e.meeting_id = ${meetings.id} and e.kind = 'action' and e.done_at is null ${a.role === "contractor" ? sql`and e.owner_id = ${a.userId}` : sql``})`,
      points: sql<number>`(select coalesce(sum(jsonb_array_length(s->'items')), 0)::int from jsonb_array_elements(${meetings.agenda}) s)`,
    })
    .from(meetings)
    .where(eq(meetings.projectId, a.projectId))
    .orderBy(desc(meetings.scheduledAt))
    .limit(60);
}
export async function getMeeting(a: Actor, id: string) {
  const [m] = await db.select().from(meetings).where(and(eq(meetings.id, id), eq(meetings.projectId, a.projectId)));
  if (!m) throw notFound("This meeting");
  const site = a.role === "contractor";
  const entries = await db
    .select({
      id: meetingEntries.id,
      kind: meetingEntries.kind,
      body: meetingEntries.body,
      ownerId: meetingEntries.ownerId,
      owner: users.name,
      dueDate: meetingEntries.dueDate,
      doneAt: meetingEntries.doneAt,
      workItemId: meetingEntries.workItemId,
      drawing: sql<string | null>`coalesce(${workItems.drawingNumber}, ${workItems.code})`,
      rfiId: meetingEntries.rfiId,
      rfi: rfis.number,
    })
    .from(meetingEntries)
    .leftJoin(users, eq(users.id, meetingEntries.ownerId))
    .leftJoin(workItems, eq(workItems.id, meetingEntries.workItemId))
    .leftJoin(rfis, eq(rfis.id, meetingEntries.rfiId))
    .where(and(eq(meetingEntries.meetingId, id), site ? eq(meetingEntries.ownerId, a.userId) : undefined))
    .orderBy(asc(meetingEntries.createdAt));
  return site
    ? { ...m, agenda: [] as AgendaSection[], notes: "", entries: entries.map((e) => ({ ...e, workItemId: null, drawing: null })) }
    : { ...m, entries };
}
export type MeetingDetail = Awaited<ReturnType<typeof getMeeting>>;

export const openActions = (a: Actor, limit = 8) =>
  db
    .select({ id: meetingEntries.id, body: meetingEntries.body, dueDate: meetingEntries.dueDate, owner: users.name, meetingId: meetingEntries.meetingId, number: meetings.number })
    .from(meetingEntries)
    .innerJoin(meetings, eq(meetings.id, meetingEntries.meetingId))
    .leftJoin(users, eq(users.id, meetingEntries.ownerId))
    .where(and(eq(meetingEntries.projectId, a.projectId), eq(meetingEntries.kind, "action"), isNull(meetingEntries.doneAt), a.role === "pm" ? undefined : inArray(meetingEntries.ownerId, [a.userId])))
    .orderBy(asc(meetingEntries.dueDate))
    .limit(limit);
