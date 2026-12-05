import { desc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { BaselineForm, GeneralForm, MembersForm, PackagesForm, RemindersForm, RiskForm, WorkflowForm } from "@/components/settings/forms";
import { Badge, Card, CardHead, PageHead, TabLinks } from "@/components/ui";
import { actionWords } from "@/lib/history";
import { fmtBytes, fmtDateTime } from "@/lib/time";
import { auditEvents, db, projects } from "@/server/db";
import { flat, pageActor, type Search } from "@/server/page";
import { registerFacets } from "@/server/register";
import { listMembers, systemHealth } from "@/server/settings";

export const metadata: Metadata = { title: "Settings" };
const TABS = { general: "Project", members: "Members", workflow: "Workflow", reminders: "Reminders", risk: "Risk score", baseline: "Baseline", health: "System health", audit: "Audit log" };
export default async function Settings({ searchParams }: { searchParams: Search }) {
  const a = await pageActor("pm");
  const asked = (await flat(searchParams)).tab ?? "";
  const tab = (Object.hasOwn(TABS, asked) ? asked : "general") as keyof typeof TABS;
  const [p] = await db.select().from(projects).where(eq(projects.id, a.projectId));
  return (
    <>
      <PageHead title="Settings" note={a.projectName} />
      <TabLinks active={tab} tabs={Object.entries(TABS).map(([key, label]) => ({ key, label, href: `/settings?tab=${key}` }))} />
      {tab === "general" && <GeneralForm org={a.orgName} logo={a.orgLogo} project={p!} format={a.settings.numberingFormat} />}
      {tab === "members" && <MembersForm members={await listMembers(a)} me={a.userId} />}
      {tab === "workflow" && (
        <div className="grid items-start gap-3 lg:grid-cols-[1.3fr_1fr]">
          <WorkflowForm policies={a.settings.policies} />
          <PackagesForm rows={(await registerFacets(a)).packages} />
        </div>
      )}
      {tab === "reminders" && <RemindersForm s={a.settings} />}
      {tab === "risk" && <RiskForm w={a.settings.riskWeights} />}
      {tab === "baseline" && <BaselineForm b={a.settings.baseline} />}
      {tab === "health" && <Health a={a} />}
      {tab === "audit" && <Audit a={a} />}
    </>
  );
}
type A = Awaited<ReturnType<typeof pageActor>>;

async function Health({ a }: { a: A }) {
  const h = await systemHealth(a);
  const n = (list: { n: number }[]) => list.reduce((x, y) => x + y.n, 0);
  const rows: [string, string, string, "measured" | "counted here"][] = [
    ["Database", `${fmtBytes(h.database.bytes)} in use`, "Whole database, all projects", "measured"],
    ["File storage", `${h.storage.files} files, ${fmtBytes(h.storage.bytes)}`, `${h.storage.provider}. Sample drawings are not counted`, "counted here"],
    ["Email", `${h.email.today} sent in 24 hours${h.email.real ? `, own limit ${h.email.limit}` : ""}`, `${h.email.provider}. Last 30 days: ${h.email.byStatus.map((x) => `${x.n} ${x.status}`).join(", ") || "none"}`, "counted here"],
    ["AI requests", `${h.ai.today} in 24 hours, own limit ${h.ai.limit}`, `${h.ai.ready ? `${h.ai.provider}, model ${h.ai.model}` : `Not connected: ${h.ai.reason}. Rule-based answers are used`}. Last 30 days: ${h.ai.byOutcome.map((x) => `${x.n} ${x.outcome}`).join(", ") || "none"}`, "counted here"],
    ["Automation", `${h.jobs.find((j) => j.status === "failed")?.n ?? 0} failed, ${h.jobs.find((j) => j.status === "pending")?.n ?? 0} planned`, `${n(h.jobs)} tasks in total`, "measured"],
    ["Scheduler", h.scheduler.last ? `Last call ${fmtDateTime(h.scheduler.last, a.tz)}` : "No call in the last 24 hours", h.scheduler.configured ? "The access secret is set" : "CRON_SECRET is not set, so reminders cannot run on their own", "measured"],
    ["SMS", h.sms, "Needs a provider and, in India, DLT registration", "counted here"],
    ["WhatsApp", h.whatsapp, "Needs a WhatsApp Business provider", "counted here"],
  ];
  return (
    <Card>
      <CardHead title="System health" note="Provider quotas are not shown, because most providers do not report them reliably. Check them in the provider's own console." />
      <dl className="divide-y divide-line">
        {rows.map(([k, v, d, how]) => (
          <div key={k} className="grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[150px_1fr_auto]">
            <dt className="font-medium">{k}</dt>
            <dd>
              {v}
              <span className="block text-[13px] text-muted">{d}</span>
            </dd>
            <dd>
              <Badge>{how === "measured" ? "Measured" : "Counted by SiteFlow"}</Badge>
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

async function Audit({ a }: { a: A }) {
  const rows = await db
    .select({ id: auditEvents.id, at: auditEvents.createdAt, action: auditEvents.action, reason: auditEvents.reason, before: auditEvents.before, after: auditEvents.after, who: sql<string | null>`(select name from users u where u.id = ${auditEvents.actorId})`, item: sql<string | null>`(select coalesce(w.drawing_number, w.code) from work_items w where w.id = ${auditEvents.workItemId})` })
    .from(auditEvents)
    .where(eq(auditEvents.projectId, a.projectId))
    .orderBy(desc(auditEvents.createdAt))
    .limit(150);
  return (
    <Card className="p-0">
      <div className="scroll-x">
        <table className="w-full min-w-[820px] text-[13.5px]">
          <caption className="px-5 py-4 text-left text-[13px] text-muted">The latest 150 entries. SiteFlow offers no way to edit or delete them.</caption>
          <thead>
            <tr className="text-left text-xs text-muted">
              {["Time", "Person", "Action", "Drawing", "Reason or change"].map((h) => (
                <th key={h} className="px-4 pb-2 font-medium first:pl-5">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line align-top">
                <td className="py-2.5 pl-5 whitespace-nowrap">{fmtDateTime(r.at, a.tz)}</td>
                <td className="px-4 py-2.5 whitespace-nowrap">{r.who ?? "SiteFlow"}</td>
                <td className="px-4 py-2.5">{actionWords(r.action)}</td>
                <td className="px-4 py-2.5 whitespace-nowrap">{r.item}</td>
                <td className="max-w-md px-4 py-2.5 break-words text-muted">{r.reason ?? ([r.before && `from ${JSON.stringify(r.before)}`, r.after && `to ${JSON.stringify(r.after)}`].filter(Boolean).join(" ").slice(0, 240) || "")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
