import ExcelJS from "exceljs";
import QRCode from "qrcode";
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { auditEvents, db, meetingEntries, meetings, reportRuns, revisions, rfis, transmittalItems, transmittalRecipients, transmittals, users, workItems } from "@/server/db";
import { operations } from "@/server/analytics";
import type { Actor } from "@/server/auth/session";
import { byDiscipline, metrics, upcoming, workload } from "@/server/dashboard";
import { env } from "@/server/env";
import { forbidden, notFound } from "@/server/errors";
import { bottlenecks } from "@/server/insights";
import { getMeeting } from "@/server/meetings";
import { type Cell, type Column, Doc, type Stat } from "@/server/pdf/document";
import { visibleItems } from "@/server/permissions";
import { exportRegister, type ItemRow, type RegisterQuery, registerQuery } from "@/server/register";
import { visibleRfis } from "@/server/rfis";
import { getTransmittal, visibleTransmittals } from "@/server/transmittals";
import { describeProject } from "@/server/summary";
import { DISCIPLINE_LABEL, DISCIPLINES, PRIORITY_LABEL, REVISION_STATUS_LABEL, RFI_LABEL, type Role, ROLE_LABEL, revLabel, STATUS_LABEL } from "@/lib/domain";
import { addDays, diffDays, dueText, fmtDate, fmtDateTime, fmtDuration, plural, since, todayIn, zoned } from "@/lib/time";

// Reports are built from the same permission-aware queries as the screens, at the moment they are requested.
// They take milliseconds, so nothing is cached and a report can never be older than its data.

export const reportParams = z.object({
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  discipline: z.enum(DISCIPLINES).optional().catch(undefined),
  tower: z.string().max(40).optional().catch(undefined),
});
export type ReportParams = z.infer<typeof reportParams>;
type Table = { title: string; columns: Column[]; rows: Cell[][]; empty?: string };
export type Report = { title: string; period: string; intro?: string; summary: Stat[]; chart?: { title: string; bars: { label: string; value: number }[] }; tables: Table[] };
type Range = { from: Date; to: Date; label: string };
type Def = { title: string; description: string; roles: Role[]; period?: "day" | "week" | "month"; build: (a: Actor, p: ReportParams, r: Range) => Promise<Omit<Report, "title" | "period">> };

const ALL: Role[] = ["pm", "architect", "structural", "mep", "contractor"];
const DESIGN: Role[] = ["pm", "architect", "structural", "mep"];
const LEADS: Role[] = ["pm", "architect"];
const num = (n: number | null | undefined, unit: string) => (n == null ? "No data yet" : `${Math.round(n * 10) / 10} ${unit}`);
const reg = (p: ReportParams, o: Record<string, unknown>): RegisterQuery => registerQuery.parse({ discipline: p.discipline, tower: p.tower, ...o });
const itemFilter = (p: ReportParams): SQL | undefined => and(p.discipline ? eq(workItems.discipline, p.discipline) : undefined, p.tower ? eq(workItems.tower, p.tower) : undefined);

const ITEM_COLS: Column[] = [
  { label: "Drawing", w: 19 },
  { label: "Title", w: 25 },
  { label: "Rev", w: 5 },
  { label: "Status", w: 14 },
  { label: "With", w: 13 },
  { label: "For", w: 8 },
  { label: "Due", w: 10 },
  { label: "Next action", w: 18 },
];
const itemRow = (r: ItemRow): Cell[] => [r.label, r.title, r.latestRevision === null ? "" : revLabel(r.latestRevision), STATUS_LABEL[r.status], r.owner ?? "", r.owner ? since(r.ownerSince) : "", fmtDate(r.dueDate), r.next];
const delayed = (a: Actor): Column[] => [...ITEM_COLS.slice(0, 2), { label: "With", w: 13 }, { label: "For", w: 8 }, { label: "Due", w: 10 }, { label: "Delay", w: 11 }, { label: "Reason given", w: 18 }, { label: "Next action", w: 16 }].slice(0, a.role === "contractor" ? 2 : 8);

async function progress(a: Actor, _p: ReportParams, r: Range): ReturnType<Def["build"]> {
  const [m, ops, w, top, next] = await Promise.all([metrics(a), operations(db, a.projectId, r.from, r.to), workload(a), bottlenecks(a, 8), upcoming(a, 15)]);
  return {
    intro: describeProject(m, ops, `the period ${r.label}`, []),
    summary: [
      { label: "Drawings", value: String(m.drawings) },
      { label: "Approved", value: `${m.approved}` },
      { label: "In review", value: String(m.inReview) },
      { label: "Overdue", value: String(m.overdue) },
      { label: "Blocked", value: String(m.blocked) },
      { label: "Open site queries", value: String(m.openRfis) },
      { label: "Approvals in period", value: String(ops.approvals) },
      { label: "Corrections in period", value: String(ops.corrections) },
      { label: "Issued in period", value: String(ops.issued) },
      { label: "Average review", value: num(ops.reviewHours, "h") },
      { label: "Average acknowledgement", value: num(ops.ackHours, "h") },
      { label: "Not acknowledged", value: String(m.unacknowledged) },
    ],
    chart: { title: "Open work by team", bars: w.map((x) => ({ label: ROLE_LABEL[x.role], value: x.open })) },
    tables: [
      { title: "Resolve first", columns: [{ label: "Issue", w: 46 }, { label: "With", w: 14 }, { label: "Next action", w: 24 }, { label: "Risk", w: 6, right: true }], rows: top.map((b) => [b.explanation, b.owner, b.next, b.score]), empty: "No bottleneck found." },
      { title: "Deadlines in the next 2 weeks", columns: ITEM_COLS, rows: next.map(itemRow), empty: "No deadline in the next 2 weeks." },
    ],
  };
}
const count = (rows: ItemRow[], f: (r: ItemRow) => boolean) => String(rows.filter(f).length);

export const REPORTS = {
  daily: { title: "Daily project status", description: "Where the project stands this evening and what moved today", roles: LEADS, period: "day", build: progress },
  weekly: { title: "Weekly project progress", description: "The week in one document for the coordination meeting", roles: LEADS, period: "week", build: progress },
  pending: {
    title: "Pending drawing register",
    description: "Every drawing not yet approved, who has it and what happens next",
    roles: DESIGN,
    async build(a, p) {
      const rows = (await exportRegister(a, reg(p, { flag: "open", sort: "waiting" }))).filter((r) => !r.approvedAt);
      return { summary: [{ label: "Pending", value: String(rows.length) }, { label: "Overdue", value: count(rows, (r) => r.overdue) }, { label: "Blocked", value: count(rows, (r) => r.blocked) }, { label: "In review", value: count(rows, (r) => ["awaiting_review", "under_review", "resubmitted"].includes(r.status)) }], tables: [{ title: "Pending items, longest waiting first", columns: ITEM_COLS, rows: rows.map(itemRow) }] };
    },
  },
  overdue: {
    title: "Overdue drawing report",
    description: "Missed deadlines with the person responsible and the reason given",
    roles: DESIGN,
    async build(a, p) {
      const rows = await exportRegister(a, reg(p, { flag: "overdue", sort: "due" }));
      const today = todayIn(a.tz);
      const days = rows.map((r) => diffDays(today, r.dueDate!));
      const by = new Map<string, number>();
      rows.forEach((r) => by.set(r.owner ?? "Nobody", (by.get(r.owner ?? "Nobody") ?? 0) + 1));
      return { summary: [{ label: "Overdue", value: String(rows.length) }, { label: "Longest delay", value: rows.length ? plural(Math.max(...days), "day") : "None" }, { label: "Average delay", value: rows.length ? num(days.reduce((x, y) => x + y, 0) / rows.length, "days") : "None" }], chart: { title: "Overdue by person", bars: [...by].map(([label, value]) => ({ label, value })) }, tables: [{ title: "Overdue items", columns: delayed(a), rows: rows.map((r, i) => [r.label, r.title, r.owner, since(r.ownerSince), fmtDate(r.dueDate), plural(days[i]!, "day"), r.delayReason, r.next]), empty: "Nothing is overdue." }] };
    },
  },
  workload: {
    title: "Department workload",
    description: "Open and overdue work for each team and discipline",
    roles: LEADS,
    async build(a) {
      const [w, d] = await Promise.all([workload(a), byDiscipline(a)]);
      const group = DISCIPLINES.map((x) => d.filter((y) => y.discipline === x).reduce((s, y) => ({ drawings: s.drawings + y.drawings, approved: s.approved + y.approved, open: s.open + y.open, overdue: s.overdue + y.overdue }), { drawings: 0, approved: 0, open: 0, overdue: 0 }));
      return { summary: w.map((x) => ({ label: ROLE_LABEL[x.role], value: `${x.open} open` })), chart: { title: "Open work by team", bars: w.map((x) => ({ label: ROLE_LABEL[x.role], value: x.open })) }, tables: [{ title: "Teams", columns: [{ label: "Team", w: 30 }, { label: "Open", w: 12, right: true }, { label: "Overdue", w: 12, right: true }, { label: "Average time held (design work)", w: 24, right: true }], rows: w.map((x) => [ROLE_LABEL[x.role], x.open, x.overdue, num(x.waiting_days, "days")]) }, { title: "Disciplines", columns: [{ label: "Discipline", w: 30 }, { label: "Drawings", w: 12, right: true }, { label: "Approved", w: 12, right: true }, { label: "Open", w: 12, right: true }, { label: "Overdue", w: 12, right: true }], rows: DISCIPLINES.map((x, i) => [DISCIPLINE_LABEL[x], group[i]!.drawings, group[i]!.approved, group[i]!.open, group[i]!.overdue]) }] };
    },
  },
  reviews: {
    title: "Review and approval report",
    description: "Decisions taken in the period and how long each review took",
    roles: DESIGN,
    period: "month",
    async build(a, p, r) {
      const rows = await db
        .select({ at: auditEvents.createdAt, action: auditEvents.action, reason: auditEvents.reason, who: users.name, dn: workItems.drawingNumber, code: workItems.code, title: workItems.title, rev: revisions.number, submitted: revisions.submittedAt })
        .from(auditEvents)
        .innerJoin(workItems, eq(workItems.id, auditEvents.workItemId))
        .innerJoin(users, eq(users.id, auditEvents.actorId))
        .leftJoin(revisions, eq(revisions.id, auditEvents.revisionId))
        .where(and(visibleItems(a), itemFilter(p), inArray(auditEvents.action, ["approve", "request_changes"]), gte(auditEvents.createdAt, r.from), lt(auditEvents.createdAt, r.to)))
        .orderBy(desc(auditEvents.createdAt))
        .limit(5000);
      const took = rows.flatMap((x) => (x.submitted && x.submitted < x.at ? [x.at.getTime() - x.submitted.getTime()] : []));
      return { summary: [{ label: "Approvals", value: String(rows.filter((x) => x.action === "approve").length) }, { label: "Corrections requested", value: String(rows.filter((x) => x.action !== "approve").length) }, { label: "Average review time", value: took.length ? fmtDuration(took.reduce((x, y) => x + y, 0) / took.length) : "No data yet" }], tables: [{ title: "Decisions", columns: [{ label: "Date", w: 14 }, { label: "Drawing", w: 19 }, { label: "Title", w: 24 }, { label: "Rev", w: 5 }, { label: "Decision", w: 13 }, { label: "By", w: 12 }, { label: "Review took", w: 9 }, { label: "Remarks", w: 22 }], rows: rows.map((x) => [fmtDateTime(x.at, a.tz), x.dn ?? x.code, x.title, x.rev === null ? "" : revLabel(x.rev), x.action === "approve" ? "Approved" : "Correction", x.who, x.submitted && x.submitted < x.at ? fmtDuration(x.at.getTime() - x.submitted.getTime()) : "", x.reason]), empty: "No decision in this period." }] };
    },
  },
  revisions: {
    title: "Drawing revision register",
    description: "Every revision with its status, checksum and approval",
    roles: DESIGN,
    async build(a, p) {
      const rows = await db
        .select({ dn: workItems.drawingNumber, title: workItems.title, n: revisions.number, status: revisions.status, up: revisions.uploadedAt, ok: revisions.approvedAt, issued: revisions.issuedAt, sha: revisions.sha256, locked: revisions.lockedAt, by: users.name, d: workItems.discipline })
        .from(revisions)
        .innerJoin(workItems, eq(workItems.id, revisions.workItemId))
        .leftJoin(users, eq(users.id, revisions.approvedById))
        .where(and(visibleItems(a), itemFilter(p), isNotNull(revisions.fileId), a.role === "pm" || a.role === "architect" ? undefined : sql`(${revisions.lockedAt} is not null or ${workItems.discipline} = ${a.role === "structural" ? "STR" : "MEP"})`))
        .orderBy(asc(workItems.drawingNumber), desc(revisions.number))
        .limit(5000);
      const c = (s: string) => String(rows.filter((r) => r.status === s).length);
      return { summary: [{ label: "Revisions", value: String(rows.length) }, { label: "Current on site", value: c("current") }, { label: "Superseded", value: c("superseded") }, { label: "Approved, not issued", value: c("approved") }], tables: [{ title: "Revisions", columns: [{ label: "Drawing", w: 20 }, { label: "Title", w: 26 }, { label: "Rev", w: 5 }, { label: "Status", w: 16 }, { label: "Uploaded", w: 11 }, { label: "Approved", w: 11 }, { label: "Approved by", w: 13 }, { label: "Issued", w: 11 }, { label: "SHA-256 (start)", w: 13 }], rows: rows.map((r) => [r.dn, r.title, revLabel(r.n), REVISION_STATUS_LABEL[r.status], fmtDate(r.up, a.tz), fmtDate(r.ok, a.tz), r.by ?? "", fmtDate(r.issued, a.tz), r.sha?.slice(0, 12)]) }] };
    },
  },
  transmittals: {
    title: "Transmittal and acknowledgement report",
    description: "What was issued, to whom, and whether receipt is confirmed",
    roles: ALL,
    period: "month",
    async build(a, _p, r) {
      const rows = await db
        .select({ number: transmittals.number, at: transmittals.issuedAt, purpose: transmittals.purpose, dn: workItems.drawingNumber, code: workItems.code, rev: revisions.number, status: revisions.status, to: users.name, ack: transmittalRecipients.acknowledgedAt })
        .from(transmittals)
        .innerJoin(transmittalItems, eq(transmittalItems.transmittalId, transmittals.id))
        .innerJoin(transmittalRecipients, eq(transmittalRecipients.transmittalId, transmittals.id))
        .innerJoin(users, eq(users.id, transmittalRecipients.userId))
        .innerJoin(workItems, eq(workItems.id, transmittalItems.workItemId))
        .innerJoin(revisions, eq(revisions.id, transmittalItems.revisionId))
        .where(and(visibleTransmittals(a), visibleItems(a), a.role === "contractor" ? eq(transmittalRecipients.userId, a.userId) : undefined, gte(transmittals.issuedAt, r.from), lt(transmittals.issuedAt, r.to)))
        .orderBy(desc(transmittals.issuedAt))
        .limit(5000);
      const took = rows.flatMap((x) => (x.ack ? [x.ack.getTime() - x.at.getTime()] : []));
      return { summary: [{ label: "Transmittals", value: String(new Set(rows.map((x) => x.number)).size) }, { label: "Drawings issued", value: String(rows.length) }, { label: "Not acknowledged", value: String(rows.filter((x) => !x.ack).length) }, { label: "Average acknowledgement", value: took.length ? fmtDuration(took.reduce((x, y) => x + y, 0) / took.length) : "No data yet" }], tables: [{ title: "Issued drawings", columns: [{ label: "Transmittal", w: 10 }, { label: "Issued", w: 15 }, { label: "Drawing", w: 20 }, { label: "Rev", w: 5 }, { label: "Status now", w: 14 }, { label: "Purpose", w: 13 }, { label: "To", w: 13 }, { label: "Acknowledged", w: 15 }], rows: rows.map((x) => [x.number, fmtDateTime(x.at, a.tz), x.dn ?? x.code, revLabel(x.rev), REVISION_STATUS_LABEL[x.status], x.purpose, x.to, x.ack ? fmtDateTime(x.ack, a.tz) : "Pending"]), empty: "Nothing was issued in this period." }] };
    },
  },
  rfis: {
    title: "RFI register",
    description: "Site queries with their age, owner and answer",
    roles: ALL,
    async build(a) {
      const rows = await db
        .select({ r: rfis, who: users.name, dn: workItems.drawingNumber, code: workItems.code })
        .from(rfis)
        .leftJoin(users, eq(users.id, rfis.assigneeId))
        .leftJoin(workItems, eq(workItems.id, rfis.workItemId))
        .where(visibleRfis(a))
        .orderBy(desc(rfis.createdAt))
        .limit(5000);
      const open = rows.filter(({ r }) => !["accepted", "closed"].includes(r.status));
      const age = open.map(({ r }) => Date.now() - r.createdAt.getTime());
      return { summary: [{ label: "Queries", value: String(rows.length) }, { label: "Open", value: String(open.length) }, { label: "Average age of open", value: age.length ? fmtDuration(age.reduce((x, y) => x + y, 0) / age.length) : "None" }, { label: "Need a new revision", value: String(rows.filter(({ r }) => r.revisionRequired).length) }], tables: [{ title: "Site queries", columns: [{ label: "RFI", w: 8 }, { label: "Subject", w: 22 }, { label: "Drawing", w: 18 }, { label: "Priority", w: 8 }, { label: "Status", w: 13 }, { label: "With", w: 12 }, { label: "Raised", w: 10 }, { label: "Due", w: 10 }, { label: "Response", w: 24 }], rows: rows.map(({ r, who, dn, code }) => [r.number, r.subject, dn ?? code ?? "", PRIORITY_LABEL[r.priority], RFI_LABEL[r.status], who ?? "", fmtDate(r.createdAt, a.tz), fmtDate(r.dueDate), r.response ?? ""]), empty: "No site query yet." }] };
    },
  },
  blocked: {
    title: "Blocked work report",
    description: "Which drawing holds up which work, worst first",
    roles: DESIGN,
    async build(a, p) {
      const [rows, causes] = await Promise.all([exportRegister(a, reg(p, { flag: "blocked", sort: "due" })), bottlenecks(a, 30)]);
      const holding = causes.filter((b) => b.direct.length);
      return { summary: [{ label: "Blocked items", value: String(rows.length) }, { label: "Drawings causing it", value: String(holding.length) }], tables: [{ title: "What to resolve", columns: [{ label: "Issue", w: 40 }, { label: "With", w: 13 }, { label: "Directly waiting", w: 40 }, { label: "In total", w: 8, right: true }, { label: "Risk", w: 6, right: true }], rows: holding.map((b) => [b.explanation, b.owner, b.direct.map((d) => d.label).join(", "), b.downstream, b.score]), empty: "Nothing is blocked." }, { title: "Blocked items", columns: ITEM_COLS, rows: rows.map(itemRow), empty: "Nothing is blocked." }] };
    },
  },
  waiting: {
    title: "Waiting-time analysis",
    description: "How long work stays at each stage, from the recorded history",
    roles: LEADS,
    period: "month",
    async build(a, _p, r) {
      const { rows } = await db.execute<{ stage: keyof typeof STATUS_LABEL; n: number; avg: number; max: number }>(sql`
        select from_status as stage, count(*)::int as n, (avg(dwell_seconds) / 3600)::float8 as avg, (max(dwell_seconds) / 3600)::float8 as max from audit_events
        where project_id = ${a.projectId} and dwell_seconds is not null and from_status is not null and from_status <> 'draft' and created_at >= ${r.from} and created_at < ${r.to}
        group by 1 order by 3 desc`);
      const ops = await operations(db, a.projectId, r.from, r.to);
      return { summary: [{ label: "Acknowledgement", value: num(ops.ackHours, "h") }, { label: "Handoff to start of work", value: num(ops.handoffHours, "h") }, { label: "Review", value: num(ops.reviewHours, "h") }, { label: "Submission to approval", value: num(ops.approvalDays, "days") }], chart: { title: "Average hours at each stage", bars: rows.slice(0, 10).map((x) => ({ label: STATUS_LABEL[x.stage], value: x.avg })) }, tables: [{ title: "Stages completed in the period", columns: [{ label: "Stage", w: 30 }, { label: "Times", w: 10, right: true }, { label: "Average", w: 14, right: true }, { label: "Longest", w: 14, right: true }], rows: rows.map((x) => [STATUS_LABEL[x.stage], x.n, fmtDuration(x.avg * 3_600_000), fmtDuration(x.max * 3_600_000)]), empty: "No stage was completed in this period." }] };
    },
  },
  actions: {
    title: "Meeting action tracker",
    description: "Actions agreed in meetings, with owners and deadlines",
    roles: ALL,
    async build(a) {
      const rows = await db
        .select({ e: meetingEntries, who: users.name, m: meetings.number, at: meetings.scheduledAt, dn: workItems.drawingNumber })
        .from(meetingEntries)
        .innerJoin(meetings, eq(meetings.id, meetingEntries.meetingId))
        .leftJoin(users, eq(users.id, meetingEntries.ownerId))
        .leftJoin(workItems, eq(workItems.id, meetingEntries.workItemId))
        .where(and(eq(meetingEntries.projectId, a.projectId), eq(meetingEntries.kind, "action"), a.role === "contractor" ? eq(meetingEntries.ownerId, a.userId) : undefined))
        .orderBy(sql`${meetingEntries.doneAt} is not null`, asc(meetingEntries.dueDate));
      const today = todayIn(a.tz);
      const open = rows.filter((x) => !x.e.doneAt);
      return { summary: [{ label: "Actions", value: String(rows.length) }, { label: "Open", value: String(open.length) }, { label: "Overdue", value: String(open.filter((x) => x.e.dueDate && x.e.dueDate < today).length) }], tables: [{ title: "Actions", columns: [{ label: "Meeting", w: 10 }, { label: "Held", w: 11 }, { label: "Action", w: 40 }, { label: "Owner", w: 14 }, { label: "Due", w: 11 }, { label: "Status", w: 13 }, { label: "Drawing", w: 18 }], rows: rows.map((x) => [x.m, fmtDate(x.at, a.tz), x.e.body, x.who ?? "", fmtDate(x.e.dueDate), x.e.doneAt ? `Done ${fmtDate(x.e.doneAt, a.tz)}` : dueText(x.e.dueDate, today), a.role === "contractor" ? "" : x.dn]), empty: "No action recorded yet." }] };
    },
  },
} satisfies Record<string, Def>;
export type ReportType = keyof typeof REPORTS;
const defs = REPORTS as Record<ReportType, Def>;
export const reportsFor = (role: Role) => (Object.keys(defs) as ReportType[]).filter((k) => defs[k].roles.includes(role)).map((type) => ({ type, title: defs[type].title, description: defs[type].description, period: defs[type].period ?? null }));

export function rangeOf(a: Actor, d: Pick<Def, "period">, p: ReportParams): Range {
  const today = todayIn(a.tz);
  const to = p.to ?? today;
  const back = { day: 0, week: 6, month: 29 }[d.period ?? "month"];
  const from = p.from && p.from <= to ? p.from : addDays(to, -back);
  return { from: zoned(from, "00:00", a.tz), to: zoned(addDays(to, 1), "00:00", a.tz), label: from === to ? fmtDate(to) : `${fmtDate(from)} to ${fmtDate(to)}` };
}
export async function buildReport(a: Actor, type: string, params: ReportParams): Promise<Report> {
  const d = Object.hasOwn(defs, type) ? defs[type as ReportType] : null;
  if (!d) throw notFound("This report");
  if (!d.roles.includes(a.role)) throw forbidden("This report is not available for your role.");
  const r = rangeOf(a, d, params);
  return { title: d.title, period: d.period ? `Period ${r.label}` : `Position on ${fmtDate(todayIn(a.tz))}`, ...(await d.build(a, params, r)) };
}

// --- Output ---

export const FORMATS = { pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", csv: "text/csv; charset=utf-8" } as const;
export type Format = keyof typeof FORMATS;
export async function exportReport(a: Actor, type: string, format: Format, params: ReportParams) {
  const started = performance.now();
  const r = await buildReport(a, type, params);
  const body = await render(a, r, format);
  await logRun(a, type, format, params, r.tables.reduce((n, t) => n + t.rows.length, 0), performance.now() - started);
  return { body, mime: FORMATS[format], name: `${a.projectCode}-${type}-${todayIn(a.tz)}.${format}` };
}
export async function exportRegisterFile(a: Actor, q: RegisterQuery, format: Format) {
  const started = performance.now();
  const rows = await exportRegister(a, q);
  const site = a.role === "contractor";
  const columns: Column[] = site ? [{ label: "Drawing", w: 20 }, { label: "Title", w: 34 }, { label: "Tower", w: 8 }, { label: "Floor", w: 8 }, { label: "Current revision", w: 12 }, { label: "Status", w: 16 }, { label: "Progress", w: 9, right: true }] : [{ label: "Item", w: 9 }, { label: "Drawing", w: 19 }, { label: "Title", w: 24 }, { label: "Discipline", w: 11 }, { label: "Tower", w: 6 }, { label: "Floor", w: 6 }, { label: "Rev", w: 5 }, { label: "Status", w: 14 }, { label: "With", w: 12 }, { label: "For", w: 7 }, { label: "Due", w: 10 }, { label: "Priority", w: 8 }, { label: "Flags", w: 12 }];
  const body = await render(
    a,
    {
      title: "Drawing register",
      period: `Position on ${fmtDateTime(new Date(), a.tz)}`,
      summary: [{ label: "Items", value: String(rows.length) }, ...(site ? [] : [{ label: "Overdue", value: count(rows, (r) => r.overdue) }, { label: "Blocked", value: count(rows, (r) => r.blocked) }])],
      tables: [{ title: "Register", columns, rows: rows.map((r) => (site ? [r.label, r.title, r.tower, r.floor, r.releasedRevision === null ? "" : revLabel(r.releasedRevision), STATUS_LABEL[r.status], `${r.progress}%`] : [r.code, r.drawingNumber, r.title, DISCIPLINE_LABEL[r.discipline], r.tower, r.floor, r.latestRevision === null ? "" : revLabel(r.latestRevision), STATUS_LABEL[r.status], r.owner, r.owner ? since(r.ownerSince) : "", fmtDate(r.dueDate), PRIORITY_LABEL[r.priority], [r.overdue && "Overdue", r.blocked && "Blocked", r.unacknowledged && "Not acknowledged"].filter(Boolean).join(", ")])) }],
    },
    format,
  );
  await logRun(a, "register", format, {}, rows.length, performance.now() - started);
  return { body, mime: FORMATS[format], name: `${a.projectCode}-register-${todayIn(a.tz)}.${format}` };
}
const logRun = (a: Actor, type: string, format: string, params: ReportParams, rows: number, ms: number) =>
  db.insert(reportRuns).values({ projectId: a.projectId, userId: a.userId, type, format, rows, durationMs: Math.round(ms), params: Object.fromEntries(Object.entries(params).filter(([, v]) => v)) as Record<string, string> });

async function render(a: Actor, r: Report, format: Format): Promise<Uint8Array> {
  if (format === "csv") {
    const t = r.tables.at(-1)!;
    // A leading = + - @ would be run as a formula by Excel.
    const cell = (c: Cell) => `"${String(c ?? "").replace(/^([=+\-@\t\r])/, "'$1").replaceAll('"', '""')}"`;
    return new TextEncoder().encode("﻿" + [t.columns.map((c) => cell(c.label)), ...t.rows.map((x) => x.map(cell))].map((x) => x.join(",")).join("\r\n"));
  }
  const made = `Generated ${fmtDateTime(new Date(), a.tz)} by ${a.name}`;
  if (format === "pdf") {
    const doc = await Doc.create({ title: r.title, subtitle: `${a.projectName} (${a.projectCode})   |   ${r.period}`, org: a.orgName, logo: a.orgLogo, footer: `${made}   |   ${a.projectName}`, landscape: true });
    if (r.intro) doc.text(r.intro, { size: 10, gap: 10 });
    doc.stats(r.summary);
    if (r.chart) doc.bars(r.chart.title, r.chart.bars);
    for (const t of r.tables) {
      doc.heading(t.title);
      doc.table(t.columns, t.rows, t.empty);
    }
    return doc.save();
  }
  const wb = new ExcelJS.Workbook();
  wb.creator = a.orgName;
  const s = wb.addWorksheet("Summary");
  s.columns = [{ width: 34 }, { width: 60 }];
  s.addRows([[r.title], [a.projectName, r.period], [made], [], ...(r.intro ? [[r.intro.replace(/\n/g, " ")], []] : []), ...r.summary.map((x) => [x.label, x.value])]);
  s.getRow(1).font = { bold: true, size: 16 };
  for (const t of r.tables) {
    const ws = wb.addWorksheet(t.title.replace(/[\\/*?:[\]]/g, " ").slice(0, 31), { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = t.columns.map((c) => ({ header: c.label, width: Math.max(10, c.w * 1.25) }));
    ws.addRows(t.rows.map((x) => x.map((c) => c ?? "")));
    const h = ws.getRow(1);
    h.font = { bold: true, color: { argb: "FFFFFFFF" } };
    h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF111111" } };
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: t.columns.length } };
    ws.eachRow((row, n) => n > 1 && (row.alignment = { vertical: "top", wrapText: true }));
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

export async function transmittalPdf(a: Actor, id: string) {
  const t = await getTransmittal(a, id);
  const doc = await Doc.create({ title: `Transmittal ${t.number}`, subtitle: `${a.projectName} (${a.projectCode})   |   Issued ${fmtDateTime(t.issuedAt, a.tz)}`, org: a.orgName, logo: a.orgLogo, footer: `${t.number}   |   Printed ${fmtDateTime(new Date(), a.tz)} by ${a.name}` });
  doc.stats([{ label: "Purpose", value: t.purpose }, { label: "Drawings", value: String(t.items.length) }, { label: "Issued by", value: t.issuedBy }]);
  if (t.notes) {
    doc.heading("Notes");
    doc.text(t.notes, { gap: 8 });
  }
  doc.heading("Drawings");
  doc.table([{ label: "Drawing", w: 26 }, { label: "Title", w: 40 }, { label: "Rev", w: 7 }, { label: "SHA-256 (start)", w: 18 }], t.items.map((i) => [i.drawingNumber ?? i.code, i.title, revLabel(i.number), i.sha256?.slice(0, 16)]));
  doc.heading("Recipients");
  doc.table([{ label: "Name", w: 40 }, { label: "Receipt acknowledged", w: 40 }], t.recipients.map((r) => [r.name, r.acknowledgedAt ? fmtDateTime(r.acknowledgedAt, a.tz) : "Pending"]));
  await doc.image(await QRCode.toBuffer(`${env.APP_URL}/verify/${t.verifyToken}`, { margin: 0, width: 300 }), 84, "Scan to check that this transmittal is genuine. The page shows the number, date and how many drawings are still current. It does not show drawings.\nAcknowledgement in SiteFlow records receipt. It is not a legal digital signature.");
  return { body: await doc.save(), name: `${a.projectCode}-${t.number}.pdf` };
}

export async function minutesPdf(a: Actor, id: string) {
  const m = await getMeeting(a, id);
  if (a.role === "contractor") throw forbidden("Minutes are shared by the Project Manager.");
  const doc = await Doc.create({ title: m.status === "completed" ? "Minutes of meeting" : "Meeting agenda", subtitle: `${m.number}   |   ${m.title}   |   ${fmtDateTime(m.scheduledAt, a.tz)}${m.location ? `   |   ${m.location}` : ""}`, org: a.orgName, logo: a.orgLogo, footer: `${a.projectName}   |   Generated ${fmtDateTime(new Date(), a.tz)} by ${a.name}` });
  if (m.notes) {
    doc.heading("Notes");
    doc.text(m.notes, { gap: 8 });
  }
  const decisions = m.entries.filter((e) => e.kind === "decision");
  if (decisions.length) {
    doc.heading("Decisions");
    decisions.forEach((d) => doc.bullet(`${d.body}${d.drawing ? ` (${d.drawing})` : ""}`));
  }
  const actions = m.entries.filter((e) => e.kind === "action");
  if (actions.length) {
    doc.heading("Actions");
    doc.table([{ label: "Action", w: 46 }, { label: "Owner", w: 18 }, { label: "Due", w: 14 }, { label: "Status", w: 16 }], actions.map((x) => [`${x.body}${x.drawing ? ` (${x.drawing})` : ""}`, x.owner, fmtDate(x.dueDate), x.doneAt ? "Done" : "Open"]));
  }
  if (m.agenda.length) doc.heading(m.status === "completed" ? "Agenda as discussed" : "Agenda");
  for (const s of m.agenda) {
    doc.text(s.title, { bold: true, size: 10, gap: 1 });
    s.items.forEach((i) => doc.bullet(i.text));
    doc.text("", { size: 4, gap: 2 });
  }
  return { body: await doc.save(), name: `${a.projectCode}-${m.number}.pdf` };
}
