import { desc, eq } from "drizzle-orm";
import { Download, FileText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ReportFilters } from "@/components/report/filters";
import { Bar, buttonClass, Card, CardHead, PageHead } from "@/components/ui";
import { cn } from "@/lib/cn";
import { fmtDateTime } from "@/lib/time";
import { db, reportRuns } from "@/server/db";
import { flat, orNotFound, pageActor, type Search } from "@/server/page";
import { registerFacets } from "@/server/register";
import { buildReport, rangeOf, REPORTS, reportParams, reportsFor } from "@/server/reports";
import { todayIn } from "@/lib/time";

export const metadata: Metadata = { title: "Reports" };
export default async function Reports({ searchParams }: { searchParams: Search }) {
  const a = await pageActor();
  const q = await flat(searchParams);
  const list = reportsFor(a.role);
  const def = list.find((r) => r.type === q.type) ?? list[0]!;
  const params = reportParams.parse(q);
  const [report, facets, runs] = await Promise.all([
    orNotFound(buildReport(a, def.type, params)),
    registerFacets(a),
    db.select({ type: reportRuns.type, format: reportRuns.format, ms: reportRuns.durationMs, at: reportRuns.createdAt }).from(reportRuns).where(eq(reportRuns.projectId, a.projectId)).orderBy(desc(reportRuns.createdAt)).limit(5),
  ]);
  const range = rangeOf(a, { period: def.period ?? undefined }, params);
  const keep = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1]));
  const file = (format: string) => `/api/reports/${def.type}?${new URLSearchParams([...keep, ["format", format]])}`;
  const filterable = ["pending", "overdue", "reviews", "revisions", "blocked"].includes(def.type);
  return (
    <>
      <PageHead title="Reports" note="Built from the register at the moment you open them." />
      <div className="grid items-start gap-3 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="no-bar flex gap-1 overflow-x-auto p-2 lg:sticky lg:top-[96px] lg:grid lg:overflow-visible">
          {list.map((r) => (
            <Link key={r.type} href={`/reports?type=${r.type}`} aria-current={r.type === def.type ? "page" : undefined} className={cn("shrink-0 rounded-2xl px-4 py-2.5 transition-colors lg:shrink", r.type === def.type ? "bg-ink text-white" : "hover:bg-fill")}>
              <span className="block text-[14px] font-medium whitespace-nowrap lg:whitespace-normal">{r.title}</span>
              <span className={cn("hidden text-xs lg:block", r.type === def.type ? "text-white/65" : "text-muted")}>{r.description}</span>
            </Link>
          ))}
        </Card>
        <div className="grid min-w-0 gap-3">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold">{report.title}</h2>
                <p className="text-[13px] text-muted">
                  {report.period}. Generated {fmtDateTime(new Date(), a.tz)}
                </p>
              </div>
              <div className="flex gap-2">
                {[["pdf", "PDF"], ["xlsx", "Excel"], ["csv", "CSV"]].map(([f, l], i) => (
                  <a key={f} href={file(f!)} className={buttonClass({ variant: i ? "secondary" : "primary", size: "sm" })}>
                    <Download /> {l}
                  </a>
                ))}
              </div>
            </div>
            {(def.period || filterable) && <ReportFilters type={def.type} period={!!def.period} filterable={filterable} towers={facets.towers} params={params} from={todayIn(a.tz, range.from)} to={todayIn(a.tz, new Date(range.to.getTime() - 1))} today={todayIn(a.tz)} />}
            {report.intro && <p className="mt-5 text-[15px] leading-relaxed whitespace-pre-line">{report.intro}</p>}
            <dl className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
              {report.summary.map((s) => (
                <div key={s.label} className="rounded-2xl bg-workspace px-4 py-3">
                  <dt className="text-xs text-muted">{s.label}</dt>
                  <dd className="tabular mt-0.5 text-[19px] font-semibold">{s.value}</dd>
                </div>
              ))}
            </dl>
          </Card>
          {report.chart && report.chart.bars.length > 0 && (
            <Card>
              <CardHead title={report.chart.title} />
              <ul className="grid gap-3">
                {report.chart.bars.map((b) => (
                  <li key={b.label} className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[210px_1fr_56px]">
                    <span>{b.label}</span>
                    <Bar value={b.value} max={Math.max(...report.chart!.bars.map((x) => x.value))} />
                    <span className="tabular font-medium sm:text-right">{Math.round(b.value * 10) / 10}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {report.tables.map((t) => (
            <Card key={t.title}>
              <CardHead title={t.title} note={t.rows.length > 50 ? `First 50 of ${t.rows.length} rows. The files contain all of them` : undefined} />
              {t.rows.length ? (
                <div className="scroll-x -mx-5">
                  <table className="w-full min-w-[820px] text-[13px]">
                    <thead>
                      <tr className="text-left text-xs text-muted">
                        {t.columns.map((c) => (
                          <th key={c.label} className={cn("px-3 pb-2 font-medium first:pl-5 last:pr-5", c.right && "text-right")}>
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {t.rows.slice(0, 50).map((r, i) => (
                        <tr key={i} className="border-t border-line align-top">
                          {t.columns.map((c, n) => (
                            <td key={n} className={cn("px-3 py-2 first:pl-5 last:pr-5", c.right && "tabular text-right", n === 0 && "font-medium")}>
                              {r[n]}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-6 text-center text-[13px] text-muted">{t.empty ?? "Nothing to show."}</p>
              )}
            </Card>
          ))}
          {runs.length > 0 && (
            <Card>
              <CardHead title="Recently generated" />
              <ul className="grid gap-2 text-[13.5px]">
                {runs.map((r, i) => (
                  <li key={i} className="flex items-center gap-3">
                    <FileText className="size-4 text-muted" />
                    <span className="flex-1">{r.type === "register" ? "Drawing register" : (REPORTS as Record<string, { title: string }>)[r.type]?.title}, {r.format.toUpperCase()}</span>
                    <span className="text-muted">{fmtDateTime(r.at, a.tz)}</span>
                    <span className="tabular w-16 text-right text-muted">{(r.ms / 1000).toFixed(2)} s</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
