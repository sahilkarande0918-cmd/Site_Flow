import { ArrowDown, ArrowUp, Info } from "lucide-react";
import type { Metadata } from "next";
import { TrendChart } from "@/components/dashboard/trend-chart-lazy";
import { Badge, Card, CardHead, LinkButton, Notice, PageHead, TabLinks } from "@/components/ui";
import { cn } from "@/lib/cn";
import { fmtDate } from "@/lib/time";
import { change, comparePeriods, estimateHours, type Ops, rfiAge } from "@/server/analytics";
import { metrics, trends } from "@/server/dashboard";
import { flat, pageActor, type Search } from "@/server/page";

export const metadata: Metadata = { title: "Business impact" };
const n1 = (v: number) => (Math.round(v * 10) / 10).toString();
export default async function Impact({ searchParams }: { searchParams: Search }) {
  const a = await pageActor("pm", "architect");
  const days = { "7": 7, "30": 30, "90": 90 }[(await flat(searchParams)).days ?? ""] ?? 30;
  const [c, m, age, t] = await Promise.all([comparePeriods({ id: a.projectId }, days), metrics(a), rfiAge(a.projectId), trends(a)]);
  const base = a.settings.baseline;
  const saved = estimateHours(c.current, base);
  const weeks = days / 7;
  type Row = { label: string; hint: string; now: number | null; before: number | null; base?: number; unit: string; lower: boolean };
  const g = (k: keyof Ops) => ({ now: c.current[k], before: c.previous[k] });
  const rows: Row[] = [
    { label: "From sending to start of work", hint: "Time between handing over an item and work starting on it", ...g("handoffHours"), base: base?.waitingDays && base.waitingDays * 24, unit: "h", lower: true },
    { label: "Acknowledgement", hint: "Time until receipt is confirmed, for assignments and issued drawings", ...g("ackHours"), unit: "h", lower: true },
    { label: "Review", hint: "From submission to the reviewer's decision", ...g("reviewHours"), unit: "h", lower: true },
    { label: "Submission to approval", hint: "From first submission to final approval, with all corrections", ...g("approvalDays"), base: base?.approvalDays, unit: "days", lower: true },
    { label: "Corrections per approved drawing", hint: "Rounds of correction before approval", ...g("revisionCycles"), unit: "", lower: true },
    { label: "Follow-ups sent by hand, per week", hint: "Reminders a person had to send", now: c.current.followUps / weeks, before: c.previous.followUps / weeks, base: base?.followUpsPerWeek, unit: "", lower: true },
    { label: "Automatic reminders", hint: "Sent by SiteFlow without anyone asking", ...g("reminders"), unit: "", lower: false },
    { label: "Overdue at the end of the period", hint: "Items past their deadline and not approved", ...g("overdueAtEnd"), base: base?.overdueCount, unit: "", lower: true },
  ];
  const show = (v: number | null | undefined, unit: string) => (v == null ? <span className="text-[13px] text-muted">No data yet</span> : `${n1(v)}${unit ? ` ${unit}` : ""}`);
  return (
    <>
      <PageHead title="Business impact" note={`Measured from recorded history, ${fmtDate(c.from, a.tz)} to ${fmtDate(c.to, a.tz)}, against the ${days} days before.`}>
        {a.role === "pm" && (
          <LinkButton href="/settings?tab=baseline" variant="secondary">
            {base ? "Change baseline" : "Enter your baseline"}
          </LinkButton>
        )}
      </PageHead>
      <TabLinks active={String(days)} tabs={[7, 30, 90].map((d) => ({ key: String(d), label: `${d} days`, href: `/impact?days=${d}` }))} />
      <Card className="p-0">
        <div className="scroll-x">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="px-5 py-4 font-medium">Measure</th>
                <th className="px-4 font-medium">Last {days} days</th>
                <th className="px-4 font-medium">{days} days before</th>
                <th className="px-4 font-medium">Before SiteFlow{base && <span className="block font-normal">{base.source}</span>}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className="border-t border-line">
                  <td className="px-5 py-3.5">
                    <span className="block font-medium">{r.label}</span>
                    <span className="text-[13px] text-muted">{r.hint}</span>
                  </td>
                  <td className="tabular px-4 text-[19px] font-semibold whitespace-nowrap">{show(r.now, r.unit)}</td>
                  <td className="tabular px-4 whitespace-nowrap">
                    {show(r.before, r.unit)} <Delta v={change(r.now, r.before)} lower={r.lower} />
                  </td>
                  <td className="tabular px-4 whitespace-nowrap">
                    {r.base == null ? <span className="text-[13px] text-muted">Awaiting baseline</span> : <>{show(r.base, r.unit)} <Delta v={change(r.now, r.base)} lower={r.lower} /></>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card className={cn("flex flex-col justify-between gap-5", saved && "bg-ink text-white")}>
          <div>
            <h2 className="text-[15px] font-semibold">Office hours saved, estimate</h2>
            {saved ? (
              <>
                <p className="tabular mt-3 text-[40px] leading-none font-medium">{n1(saved.hours)} h</p>
                <p className="mt-3 text-[13px] text-white/65">{saved.formula}. The minutes are your own figures from the baseline. It assumes each automatic reminder replaces one sent by hand.</p>
              </>
            ) : (
              <p className="mt-2 text-muted">Awaiting baseline. Enter how many minutes a follow-up and a report take you today, and the estimate appears here with its formula.</p>
            )}
          </div>
        </Card>
        <Card>
          <CardHead title="Now" />
          <dl className="tabular grid gap-2.5">
            {(
              [
                ["Overdue items", m.overdue],
                ["Blocked items", m.blocked],
                ["Not acknowledged in time", m.unacknowledged],
                ["Open site queries", age.open],
                ["Average age of open queries", age.avgDays === null ? "None open" : `${n1(age.avgDays)} days`],
                ["Report generation, average", c.current.reportSeconds === null ? "No report yet" : `${c.current.reportSeconds.toFixed(2)} s`],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-muted">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card>
          <CardHead title="Drawing movement" note="Per week" />
          <TrendChart data={t} />
        </Card>
      </div>
      <Notice icon={Info} className="mt-3">
        A change against an earlier period can have many causes, such as fewer drawings or a different project stage. SiteFlow reports what was recorded and does not claim the reason.
      </Notice>
    </>
  );
}
function Delta({ v, lower }: { v: number | null; lower: boolean }) {
  if (v === null || v === 0) return null;
  const good = v < 0 === lower;
  const I = v < 0 ? ArrowDown : ArrowUp;
  return (
    <Badge tone={good ? "approved" : "overdue"} className="ml-1.5 px-2 py-0.5">
      <I className="size-3" /> {Math.abs(v)}%
    </Badge>
  );
}
