import { and, asc, desc, eq, gte, ilike, or, sql } from "drizzle-orm";
import { z } from "zod";
import { auditEvents, db, rfis, users, workItems } from "@/server/db";
import { operations } from "@/server/analytics";
import type { Actor } from "@/server/auth/session";
import { metrics, pendingReceipts, pickItems, workload } from "@/server/dashboard";
import { bottlenecks } from "@/server/insights";
import { getItemDetail } from "@/server/item-detail";
import { buildAgenda } from "@/server/meetings";
import { seesWholeProject, visibleItems } from "@/server/permissions";
import { escapeLike, type ItemRow } from "@/server/register";
import { visibleRfis } from "@/server/rfis";
import { itemLabel } from "@/server/workflow";
import { DISCIPLINES, RFI_LABEL, ROLE_LABEL, SERVICES, STATUS_LABEL } from "@/lib/domain";
import { dueText, fmtDate, fmtDateTime, since, todayIn } from "@/lib/time";

// Read-only tools. Each one runs the same permission-aware queries as the screens, for the signed-in person only.
// There is no tool that writes, and none that accepts SQL, an organisation, a project or another user's identity.

export type Source = { label: string; link: string };
export type ToolResult = { title: string; lines: string[]; sources: Source[]; empty: string };
type Tool<S extends z.ZodType = z.ZodType> = { description: string; input: S; run: (a: Actor, i: z.infer<S>) => Promise<ToolResult> };
const tool = <S extends z.ZodType>(t: Tool<S>) => t as unknown as Tool;

const limit = z.number().int().min(1).max(20).default(10);
const filter = z.object({
  q: z.string().max(80).optional().describe("drawing number, title or filename"),
  discipline: z.enum(DISCIPLINES).optional().describe("ARC architecture, STR structural, MEP services"),
  service: z.enum(Object.keys(SERVICES) as [keyof typeof SERVICES]).optional().describe("EL electrical, PL plumbing, ME mechanical"),
  floor: z.string().max(20).optional().describe("for example L02 for the second floor"),
  tower: z.string().max(20).optional().describe("for example T1"),
  limit,
});
type Filter = Partial<z.infer<typeof filter>>;

const src = (i: { id: string; label: string }): Source => ({ label: i.label, link: `/drawings/${i.id}` });
const describe = (a: Actor, i: ItemRow) =>
  [
    `${i.label} ${i.title}`,
    STATUS_LABEL[i.status].toLowerCase(),
    i.owner && !["completed", "cancelled"].includes(i.status) ? `with ${i.owner} for ${since(i.ownerSince)}` : "",
    i.dueDate && !i.approvedAt && i.status !== "completed" ? dueText(i.dueDate, todayIn(a.tz)).toLowerCase() : "",
  ]
    .filter(Boolean)
    .join(", ");
const items = async (a: Actor, title: string, empty: string, o: Record<string, unknown>, f: Filter = {}): Promise<ToolResult> => {
  const { limit: n = 10, ...rest } = f;
  const rows = await pickItems(a, { ...rest, ...o }, n);
  return { title, empty, lines: rows.map((r) => describe(a, r)), sources: rows.map(src) };
};

export const TOOLS = {
  getMyTasks: tool({
    description: "Work waiting for the signed-in person to act, most urgent first",
    input: z.object({ limit }),
    run: (a, i) => items(a, "Waiting for you", "Nothing is waiting for you right now.", { owner: "me", flag: "open", sort: "due" }, i),
  }),
  searchDrawings: tool({
    description: "Find drawings by number, title, discipline, service, floor or tower",
    input: filter,
    run: (a, i) => items(a, "Matching drawings", "No matching drawing that you can see.", { sort: "due" }, i),
  }),
  getOverdueTasks: tool({
    description: "Items past their deadline and not yet approved",
    input: filter,
    run: (a, i) => items(a, "Overdue", "Nothing is overdue.", { flag: "overdue", sort: "due" }, i),
  }),
  getPendingReviews: tool({
    description: "Drawings submitted and waiting for a review decision",
    input: filter,
    run: (a, i) => items(a, "Waiting for review", "No drawing is waiting for review.", { flag: "review", sort: "waiting" }, i),
  }),
  getBlockedTasks: tool({
    description: "Work that cannot move because it waits for another drawing, and which drawing that is",
    input: filter,
    async run(a, i) {
      const rows = await pickItems(a, { ...i, flag: "blocked", sort: "due" }, i.limit);
      const out: ToolResult = { title: "Blocked work", empty: "Nothing is blocked there.", lines: [], sources: [] };
      for (const r of rows) {
        const { upstream } = await getItemDetail(a, r.id);
        const wait = upstream.filter((u) => !u.satisfied);
        out.lines.push(`${r.label} ${r.title} waits for ${wait.map((u) => `${u.label} (${STATUS_LABEL[u.status].toLowerCase()}, with ${u.owner ?? "nobody"}${u.overdue ? ", overdue" : ""})`).join(" and ")}`);
        out.sources.push(src(r), ...wait.map(src));
      }
      return out;
    },
  }),
  getBottlenecks: tool({
    description: "Items that hold up the most other work, with a calculated risk score and the reasons",
    input: z.object({ limit: z.number().int().min(1).max(10).default(5) }),
    async run(a, i) {
      const rows = await bottlenecks(a, i.limit);
      return { title: "Resolve first", empty: "No bottleneck found.", lines: rows.map((b) => `${b.explanation} With ${b.owner ?? "nobody"}. Next: ${b.next.toLowerCase()}. Risk ${b.score} of 100.${b.delayReason ? ` Reason given: ${b.delayReason}.` : ""}`), sources: rows.flatMap((b) => [src(b), ...b.direct.map(src)]) };
    },
  }),
  getProjectMetrics: tool({
    description: "Counts for the whole project and the workload of each team",
    input: z.object({}),
    async run(a) {
      const [m, w] = await Promise.all([metrics(a), seesWholeProject(a.role) ? workload(a) : []]);
      const busiest = [...w].sort((x, y) => y.open - x.open);
      return {
        title: `${a.projectName} today`,
        empty: "",
        lines: [
          `${m.items} work items, ${m.drawings} drawings`,
          `${m.approved} approved, ${m.inReview} in review`,
          `${m.overdue} overdue, ${m.blocked} blocked, ${m.unacknowledged} not acknowledged in time`,
          `${m.openRfis} open site queries`,
          ...busiest.filter((x) => x.open).map((x) => `${ROLE_LABEL[x.role]}: ${x.open} open, ${x.overdue} overdue`),
        ],
        sources: [{ label: "Drawing register", link: "/drawings" }],
      };
    },
  }),
  getReviewLoad: tool({
    description: "Which person has the most drawings waiting for review",
    input: z.object({}),
    async run(a) {
      const rows = await pickItems(a, { flag: "review", sort: "waiting" }, 100);
      const by = new Map<string, number>();
      for (const r of rows) if (r.owner) by.set(r.owner, (by.get(r.owner) ?? 0) + 1);
      return { title: "Pending reviews by person", empty: "No drawing is waiting for review.", lines: [...by].sort((x, y) => y[1] - x[1]).map(([n, c]) => `${n}: ${c}`), sources: [{ label: "Reviews", link: "/reviews" }] };
    },
  }),
  getDrawingHistory: tool({
    description: "Who did what, and when, on one drawing",
    input: z.object({ drawing: z.string().min(3).max(80).describe("drawing number or work item code") }),
    async run(a, i) {
      const like = `%${escapeLike(i.drawing)}%`;
      const [hit] = await db.select().from(workItems).where(and(visibleItems(a), or(ilike(workItems.drawingNumber, like), ilike(workItems.code, like)))).orderBy(asc(workItems.code)).limit(1);
      if (!hit) return { title: i.drawing, empty: "No drawing with that number that you can see.", lines: [], sources: [] };
      const d = await getItemDetail(a, hit.id);
      return {
        title: `${itemLabel(hit)} ${hit.title}`,
        empty: "No history yet.",
        lines: [`Now: ${describe(a, d)}`, ...d.events.slice(0, 12).map((e) => `${fmtDateTime(e.createdAt, a.tz)}: ${e.action.replaceAll("_", " ")}${e.revision === null ? "" : ` R${e.revision}`} by ${e.actor ?? "SiteFlow"}`)],
        sources: [src(d)],
      };
    },
  }),
  getUnacknowledged: tool({
    description: "Handoffs and issued drawings whose receipt has not been acknowledged, and by whom",
    input: z.object({ limit, discipline: filter.shape.discipline }),
    async run(a, i) {
      const rows = await pendingReceipts(a, i.limit, i.discipline);
      return { title: "Receipt not acknowledged", empty: "Every handoff has been acknowledged.", lines: rows.map((r) => `${r.label}: ${r.person}, sent ${since(r.sent_at)} ago`), sources: rows.map((r) => ({ label: r.label, link: r.link })) };
    },
  }),
  getOpenRFIs: tool({
    description: "Site queries that are not yet resolved",
    input: z.object({ limit }),
    async run(a, i) {
      const rows = await db
        .select({ id: rfis.id, number: rfis.number, subject: rfis.subject, status: rfis.status, dueDate: rfis.dueDate, who: users.name, createdAt: rfis.createdAt })
        .from(rfis)
        .leftJoin(users, eq(users.id, rfis.assigneeId))
        .where(and(visibleRfis(a), sql`${rfis.status} not in ('accepted','closed')`))
        .orderBy(asc(rfis.dueDate))
        .limit(i.limit);
      return { title: "Open site queries", empty: "No open site query.", lines: rows.map((r) => `${r.number} ${r.subject}: ${RFI_LABEL[r.status].toLowerCase()}, with ${r.who ?? "nobody yet"}, open for ${since(r.createdAt)}, ${dueText(r.dueDate, todayIn(a.tz)).toLowerCase()}`), sources: rows.map((r) => ({ label: r.number, link: `/queries/${r.id}` })) };
    },
  }),
  getRecentChanges: tool({
    description: "What happened in the last days: counts and the latest approvals, issues and corrections",
    input: z.object({ days: z.number().int().min(1).max(60).default(7) }),
    async run(a, i) {
      const from = new Date(Date.now() - i.days * 86_400_000);
      const recent = await db
        .select({ action: auditEvents.action, at: auditEvents.createdAt, id: workItems.id, dn: workItems.drawingNumber, code: workItems.code, title: workItems.title })
        .from(auditEvents)
        .innerJoin(workItems, eq(workItems.id, auditEvents.workItemId))
        .where(and(visibleItems(a), gte(auditEvents.createdAt, from), sql`${auditEvents.action} in (${sql.raw(a.role === "contractor" ? "'issue','complete'" : "'approve','issue','request_changes','complete','reopen'")})`))
        .orderBy(desc(auditEvents.createdAt))
        .limit(12);
      const ops = seesWholeProject(a.role) ? await operations(db, a.projectId, from, new Date()) : null;
      const word: Record<string, string> = { approve: "approved", issue: "issued to site", request_changes: "correction requested", complete: "completed", reopen: "new revision started" };
      return {
        title: `Last ${i.days} days`,
        empty: "Nothing changed in that period.",
        lines: [
          ...(ops ? [`${ops.approvals} approvals, ${ops.corrections} correction requests, ${ops.issued} drawings issued, ${ops.rfisRaised} site queries raised`] : []),
          ...recent.map((r) => `${fmtDate(r.at, a.tz)}: ${itemLabel({ drawingNumber: r.dn, code: r.code })} ${r.title}, ${word[r.action]}`),
        ],
        sources: recent.map((r) => src({ id: r.id, label: r.dn ?? r.code })),
      };
    },
  }),
  generateMeetingAgenda: tool({
    description: "The points to discuss in the next coordination meeting",
    input: z.object({}),
    async run(a) {
      if (a.role === "contractor") return { title: "Agenda", empty: "The agenda is prepared by the Project Manager.", lines: [], sources: [] };
      const agenda = seesWholeProject(a.role) ? await buildAgenda(a, new Date()) : [];
      return { title: "Points for the coordination meeting", empty: "Nothing needs discussion, or the agenda is prepared by the Project Manager.", lines: agenda.flatMap((s) => [`${s.title}:`, ...s.items.slice(0, 4).map((x) => `- ${x.text}`)]), sources: [{ label: "Meetings", link: "/meetings" }] };
    },
  }),
} satisfies Record<string, Tool>;
export type ToolName = keyof typeof TOOLS;

/** Validates the arguments, whatever produced them, and runs the tool as this person. */
export async function callTool(a: Actor, name: string, args: unknown): Promise<ToolResult> {
  const t = Object.hasOwn(TOOLS, name) ? TOOLS[name as ToolName] : null;
  if (!t) return { title: name, lines: [], sources: [], empty: "That tool does not exist." };
  const p = t.input.safeParse(args ?? {});
  if (!p.success) return { title: name, lines: [], sources: [], empty: `Invalid arguments: ${p.error.issues[0]?.message}` };
  return t.run(a, p.data);
}
export const toolSpecs = () =>
  Object.entries(TOOLS).map(([name, t]) => ({ type: "function" as const, function: { name, description: t.description, parameters: z.toJSONSchema(t.input, { io: "input" }) } }));
