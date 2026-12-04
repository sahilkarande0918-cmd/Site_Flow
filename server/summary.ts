import type { Project, Tx } from "@/server/db";
import { type Ops, operations } from "@/server/analytics";
import type { Actor } from "@/server/auth/session";
import { metrics } from "@/server/dashboard";
import { bottlenecks } from "@/server/insights";
import { DEFAULT_PREFS } from "@/lib/domain";
import { fmtDate, plural, todayIn } from "@/lib/time";

/** The project as a Project Manager sees it, for work the system does on its own. It has no user and cannot write. */
export const systemReader = (p: Project): Actor => ({
  userId: "00000000-0000-0000-0000-000000000000",
  name: "SiteFlow",
  email: "",
  prefs: DEFAULT_PREFS,
  role: "pm",
  orgId: p.orgId,
  orgName: "",
  orgLogo: null,
  projectId: p.id,
  projectName: p.name,
  projectCode: p.code,
  tz: p.timezone,
  settings: p.settings,
});

/** Plain sentences built only from counted facts. Also the fallback whenever a language model is unavailable. */
export function describeProject(m: Awaited<ReturnType<typeof metrics>>, ops: Ops, period: string, top: string[]): string {
  return [
    `${m.approved} of ${m.drawings} drawings are approved and ${m.inReview} are in review. ${plural(m.overdue, "item")} ${m.overdue === 1 ? "is" : "are"} overdue and ${m.blocked} ${m.blocked === 1 ? "is" : "are"} waiting for another drawing.`,
    `In ${period}: ${plural(ops.approvals, "approval")}, ${plural(ops.corrections, "correction request")}, ${plural(ops.issued, "drawing")} issued to site and ${plural(ops.rfisRaised, "site query", "site queries")} raised.`,
    m.unacknowledged ? `${plural(m.unacknowledged, "handoff")} not acknowledged in time.` : "",
    m.openRfis ? `${plural(m.openRfis, "site query", "site queries")} still open.` : "",
    top.length ? `Resolve first:\n${top.map((t, i) => `${i + 1}. ${t}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function projectFacts(tx: Pick<Tx, "execute">, a: Actor, days: number, now = new Date()) {
  const from = new Date(now.getTime() - days * 86_400_000);
  const [m, ops, top] = await Promise.all([metrics(a), operations(tx, a.projectId, from, now), bottlenecks(a, 5, now)]);
  const period = days === 1 ? "the last 24 hours" : `the last ${days} days (${fmtDate(todayIn(a.tz, from))} to ${fmtDate(todayIn(a.tz, now))})`;
  return { metrics: m, ops, top, period, text: describeProject(m, ops, period, top.slice(0, 3).map((b) => b.explanation)) };
}
export const summaryText = async (tx: Pick<Tx, "execute">, p: Project, days: number, now: Date) =>
  (await projectFacts(tx, systemReader(p), days, now)).text;
