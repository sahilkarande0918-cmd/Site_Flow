import { and, eq, inArray, sql } from "drizzle-orm";
import { db, dependencies, rfis, workItems } from "@/server/db";
import type { Actor } from "@/server/auth/session";
import { visibleItems } from "@/server/permissions";
import { blockedSql } from "@/server/register";
import { nextAction } from "@/server/workflow-rules";
import { APPROVED_OR_LATER, DISCIPLINE_LABEL, type Discipline, IN_REVIEW, OPEN_DESIGN, type Priority, type ProjectSettings, type RiskWeights, type Status } from "@/lib/domain";
import { diffDays, plural, todayIn } from "@/lib/time";

// Bottleneck intelligence. Every number comes from the database and a fixed formula; a language model never sets it.

export type RiskInput = {
  status: Status;
  priority: Priority;
  dueDate: string | null;
  ownerSince: Date;
  dependents: number;
  openRfis: number;
};
export type RiskFactor = { label: string; points: number };
export function riskScore(i: RiskInput, s: Pick<ProjectSettings, "riskWeights" | "ackSlaHours" | "reviewSlaHours">, today: string, now = new Date()) {
  const w: RiskWeights = s.riskWeights;
  const f: RiskFactor[] = [];
  const add = (label: string, points: number) => points > 0 && f.push({ label, points: Math.round(points) });
  const heldHours = (now.getTime() - i.ownerSince.getTime()) / 3_600_000;
  const late = i.dueDate ? diffDays(today, i.dueDate) : 0;
  if (late > 0) add(`${plural(late, "day")} overdue`, Math.min(late, 7) * w.overduePerDay);
  else if (i.dueDate && late >= -2) add("Deadline within 2 days", w.dueSoon);
  if (i.dependents) add(`${plural(i.dependents, "drawing")} waiting for it`, Math.min(i.dependents, 6) * w.perDependent);
  if (i.status === "awaiting_ack" && heldHours > s.ackSlaHours) add("Not acknowledged in time", w.ackDelay);
  if (IN_REVIEW.includes(i.status) && heldHours > s.reviewSlaHours) add("Review longer than agreed", w.reviewStage);
  if (i.priority === "critical" || i.priority === "high") add(`${i.priority === "critical" ? "Critical" : "High"} priority`, w.priority * (i.priority === "critical" ? 1.5 : 1));
  if (i.openRfis) add(`${plural(i.openRfis, "open site query", "open site queries")}`, Math.min(i.openRfis, 2) * w.openRfi);
  return { score: Math.min(100, f.reduce((a, x) => a + x.points, 0)), factors: f };
}
export const riskLevel = (score: number) => (score >= 50 ? "critical" : score >= 25 ? "high" : "watch");

/** Everything reachable downstream of a node. Safe on any graph because visited nodes are skipped. */
export function downstream(start: string, children: Map<string, string[]>): string[] {
  const seen = new Set<string>();
  const queue = [...(children.get(start) ?? [])];
  while (queue.length) {
    const n = queue.pop()!;
    if (seen.has(n) || n === start) continue;
    seen.add(n);
    queue.push(...(children.get(n) ?? []));
  }
  return [...seen];
}

export type Bottleneck = {
  id: string;
  label: string;
  title: string;
  discipline: Discipline;
  status: Status;
  owner: string | null;
  ownerId: string | null;
  dueDate: string | null;
  daysLate: number;
  waitingDays: number;
  direct: { id: string; label: string }[];
  downstream: number;
  score: number;
  level: string;
  factors: RiskFactor[];
  explanation: string;
  next: string;
  delayReason: string | null;
};

// ponytail: loads all open items and edges of one project, fine for thousands. Move to a nightly table beyond that.
export async function bottlenecks(a: Actor, limit = 8, now = new Date()): Promise<Bottleneck[]> {
  const today = todayIn(a.tz, now);
  const [open, edges, queries] = await Promise.all([
    db
      .select({
        id: workItems.id,
        dn: workItems.drawingNumber,
        code: workItems.code,
        title: workItems.title,
        discipline: workItems.discipline,
        status: workItems.status,
        template: workItems.template,
        executionHold: workItems.executionHold,
        priority: workItems.priority,
        ownerId: workItems.ownerId,
        owner: sql<string | null>`(select name from users u where u.id = ${workItems.ownerId})`,
        ownerSince: workItems.ownerSince,
        dueDate: workItems.dueDate,
        delayReason: workItems.delayReason,
        released: sql<boolean>`(${workItems.releasedRevisionId} is not null or ${workItems.sharedForDesignAt} is not null)`,
        blocked: blockedSql,
      })
      .from(workItems)
      .where(and(visibleItems(a), inArray(workItems.status, OPEN_DESIGN))),
    db.select({ from: dependencies.dependsOnId, to: dependencies.workItemId }).from(dependencies).where(eq(dependencies.projectId, a.projectId)),
    db
      .select({ id: rfis.workItemId, n: sql<number>`count(*)::int` })
      .from(rfis)
      .where(and(eq(rfis.projectId, a.projectId), inArray(rfis.status, ["open", "assigned", "investigating"])))
      .groupBy(rfis.workItemId),
  ]);
  const byId = new Map(open.map((i) => [i.id, i]));
  const children = new Map<string, string[]>();
  for (const e of edges) children.set(e.from, [...(children.get(e.from) ?? []), e.to]);
  const rfiCount = new Map(queries.map((q) => [q.id, q.n]));

  return open
    .filter((i) => i.status !== "draft" && !i.blocked) // a blocked item is a symptom, the item blocking it is the cause
    .map((i) => {
      const label = i.dn ?? i.code;
      const waitingOn = i.released ? [] : (children.get(i.id) ?? []).filter((c) => byId.has(c));
      const all = i.released ? [] : downstream(i.id, children).filter((c) => byId.has(c));
      const { score, factors } = riskScore({ ...i, dependents: all.length, openRfis: rfiCount.get(i.id) ?? 0 }, a.settings, today, now);
      const late = i.dueDate ? Math.max(0, diffDays(today, i.dueDate)) : 0;
      const waitingDays = (now.getTime() - i.ownerSince.getTime()) / 86_400_000;
      return {
        id: i.id,
        label,
        title: i.title,
        discipline: i.discipline,
        status: i.status,
        owner: i.owner,
        ownerId: i.ownerId,
        dueDate: i.dueDate,
        daysLate: late,
        waitingDays,
        direct: waitingOn.map((c) => ({ id: c, label: byId.get(c)!.dn ?? byId.get(c)!.code })),
        downstream: all.length,
        score,
        level: riskLevel(score),
        factors,
        explanation: explain(label, late, waitingDays, i.owner, waitingOn.map((c) => byId.get(c)!.discipline)),
        next: nextAction(i),
        delayReason: i.delayReason,
      };
    })
    .filter((b) => b.score > 0)
    .sort((x, y) => y.score - x.score || y.waitingDays - x.waitingDays)
    .slice(0, limit);
}

function explain(label: string, late: number, waiting: number, owner: string | null, blocks: Discipline[]): string {
  const days = Math.max(1, Math.round(waiting));
  const first = late ? `${label} is overdue by ${plural(late, "day")}` : `${label} has been with ${owner ?? "nobody"} for ${plural(days, "day")}`;
  if (!blocks.length) return first + ".";
  const groups = (Object.keys(DISCIPLINE_LABEL) as Discipline[])
    .map((d) => [d, blocks.filter((b) => b === d).length] as const)
    .filter(([, n]) => n)
    .map(([d, n]) => `${n} ${{ ARC: "architectural", STR: "structural", MEP: "MEP" }[d]}`);
  const list = groups.length > 1 ? `${groups.slice(0, -1).join(", ")} and ${groups.at(-1)}` : groups[0];
  return `${first} and blocks ${list} ${blocks.length === 1 ? "drawing" : "drawings"}.`;
}

/** The whole dependency picture for the graph view, limited to one tower and floor area to stay readable. */
export async function dependencyGraph(a: Actor, f: { tower?: string; floor?: string; focus?: string }) {
  const today = todayIn(a.tz);
  const edges = await db.select({ from: dependencies.dependsOnId, to: dependencies.workItemId }).from(dependencies).where(eq(dependencies.projectId, a.projectId));
  let ids: string[] | null = null;
  if (f.focus) {
    const down = new Map<string, string[]>();
    const up = new Map<string, string[]>();
    for (const e of edges) {
      down.set(e.from, [...(down.get(e.from) ?? []), e.to]);
      up.set(e.to, [...(up.get(e.to) ?? []), e.from]);
    }
    ids = [f.focus, ...downstream(f.focus, down), ...downstream(f.focus, up)];
  }
  const nodes = await db
    .select({
      id: workItems.id,
      dn: workItems.drawingNumber,
      code: workItems.code,
      title: workItems.title,
      discipline: workItems.discipline,
      status: workItems.status,
      owner: sql<string | null>`(select name from users u where u.id = ${workItems.ownerId})`,
      dueDate: workItems.dueDate,
      blocked: blockedSql,
      released: sql<boolean>`(${workItems.releasedRevisionId} is not null or ${workItems.sharedForDesignAt} is not null)`,
    })
    .from(workItems)
    .where(
      and(
        visibleItems(a),
        ids ? inArray(workItems.id, ids) : undefined,
        !ids && f.tower ? eq(workItems.tower, f.tower) : undefined,
        !ids && f.floor ? eq(workItems.floor, f.floor) : undefined,
        sql`${workItems.template} <> 'site_task'`,
      ),
    )
    .orderBy(workItems.code)
    .limit(150);
  const have = new Set(nodes.map((n) => n.id));
  return {
    nodes: nodes.map(({ dn, code, ...n }) => ({
      ...n,
      label: dn ?? code,
      done: n.released || APPROVED_OR_LATER.includes(n.status),
      overdue: !!n.dueDate && n.dueDate < today && OPEN_DESIGN.includes(n.status),
    })),
    edges: edges.filter((e) => have.has(e.from) && have.has(e.to)),
  };
}
export type Graph = Awaited<ReturnType<typeof dependencyGraph>>;
