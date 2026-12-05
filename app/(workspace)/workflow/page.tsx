import { sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { DependencyGraph } from "@/components/workflow/graph-lazy";
import { GraphFilters } from "@/components/workflow/filters";
import { FollowUpButton } from "@/components/drawing/actions";
import { Avatar, Badge, Card, CardHead, Empty, PageHead, TabLinks } from "@/components/ui";
import { cn } from "@/lib/cn";
import { DISCIPLINE_LABEL, type Discipline, OPEN_DESIGN, type Status, STATUS_LABEL } from "@/lib/domain";
import { dueText, plural, since, todayIn } from "@/lib/time";
import { bottlenecks, dependencyGraph } from "@/server/insights";
import { flat, isUuid, pageActor, type Search } from "@/server/page";
import { registerFacets, selectItems } from "@/server/register";
import { visibleItems } from "@/server/permissions";
import { workItems } from "@/server/db";

export const metadata: Metadata = { title: "Workflow" };
const COLUMNS: [string, Status[]][] = [
  ["To acknowledge", ["awaiting_ack"]],
  ["Not started", ["assigned"]],
  ["Preparing", ["in_progress", "waiting_info"]],
  ["In review", ["awaiting_review", "under_review", "resubmitted", "approved"]],
  ["To correct", ["changes_requested"]],
  ["Ready for site", ["final_locked", "awaiting_issue"]],
];

export default async function Workflow({ searchParams }: { searchParams: Search }) {
  const a = await pageActor("pm", "architect", "structural", "mep");
  const q = await flat(searchParams);
  const tab = q.tab === "graph" || q.tab === "bottlenecks" ? q.tab : "board";
  return (
    <>
      <PageHead title="Workflow" note="Where every drawing is now, and what holds it up." />
      <TabLinks
        active={tab}
        tabs={[
          { key: "board", label: "Who has what", href: "/workflow" },
          { key: "graph", label: "Dependencies", href: "/workflow?tab=graph" },
          { key: "bottlenecks", label: "Bottlenecks", href: "/workflow?tab=bottlenecks" },
        ]}
      />
      {tab === "board" && <Board a={a} />}
      {tab === "graph" && <Graph a={a} q={q} />}
      {tab === "bottlenecks" && <Bottlenecks a={a} />}
    </>
  );
}
type A = Awaited<ReturnType<typeof pageActor>>;

async function Board({ a }: { a: A }) {
  const today = todayIn(a.tz);
  // The longest waiting 12 of each column, with true totals.
  const cols = await Promise.all(
    COLUMNS.map(async ([label, st]) => {
      const where = sql`${visibleItems(a)} and ${workItems.status} in (${sql.join(st.map((s) => sql`${s}`), sql`, `)})`;
      const rows = await selectItems(a, where, [sql`${workItems.dueDate} < ${today} desc nulls last`, sql`${workItems.ownerSince} asc`], 200);
      return { label, st, total: rows.length, rows: rows.slice(0, 12) };
    }),
  );
  return (
    <div className="scroll-x -mx-4 px-4 pb-3 sm:-mx-7 sm:px-7 lg:-mx-9 lg:px-9">
      <div className="grid min-w-[1320px] grid-cols-6 gap-3">
        {cols.map((c) => (
          <section key={c.label} className="rounded-card bg-fill p-2.5">
            <h2 className="flex items-center justify-between px-2 pt-1 pb-2.5 text-[14px] font-semibold">
              {c.label} <span className="tabular font-normal text-muted">{c.total}</span>
            </h2>
            <ul className="grid gap-2">
              {c.rows.map((r) => (
                <li key={r.id}>
                  <Link href={`/drawings/${r.id}`} className={cn("block rounded-2xl bg-card p-3.5 transition-transform hover:-translate-y-0.5", r.overdue && "border-l-4 border-overdue-ink")}>
                    <span className="line-clamp-2 text-[13.5px] leading-snug font-medium">{r.title}</span>
                    <span className="mt-0.5 block truncate text-xs text-muted">{r.label}</span>
                    <span className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                      {r.owner ? (
                        <span className="flex min-w-0 items-center gap-1.5">
                          <Avatar name={r.owner} size={20} /> <span className="truncate">{since(r.ownerSince)}</span>
                        </span>
                      ) : (
                        <span />
                      )}
                      {r.dueDate && !r.approvedAt && <span className={cn("shrink-0", r.overdue ? "font-medium text-overdue-ink" : "text-muted")}>{dueText(r.dueDate, today)}</span>}
                    </span>
                    {r.blocked && <Badge className="mt-2">Blocked</Badge>}
                  </Link>
                </li>
              ))}
              {!c.rows.length && <li className="px-2 py-6 text-center text-[13px] text-muted">Empty</li>}
            </ul>
            {c.total > c.rows.length && (
              <Link href={`/drawings?status=${c.st.join(",")}&sort=waiting`} className="block py-3 text-center text-[13px] font-medium hover:underline">
                {c.total - c.rows.length} more
              </Link>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

async function Graph({ a, q }: { a: A; q: Record<string, string> }) {
  const facets = await registerFacets(a);
  const focus = q.focus && isUuid(q.focus) ? q.focus : undefined;
  const tower = q.tower ?? (focus ? undefined : facets.towers[0]);
  const floor = q.floor ?? (focus ? undefined : (facets.floors.find((f) => f === "L02") ?? facets.floors[0]));
  const g = await dependencyGraph(a, { focus, tower, floor });
  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-end justify-between gap-4 p-5">
        <GraphFilters towers={facets.towers} floors={facets.floors} tower={tower ?? ""} floor={floor ?? ""} focus={!!focus} />
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          {[["bg-ink", "Released"], ["bg-card border border-[#b9b6ae]", "Open"], ["bg-overdue border border-overdue-ink", "Overdue"], ["bg-sand-soft border border-sand", "Waiting for another drawing"]].map(([c, l]) => (
            <li key={l} className="flex items-center gap-1.5">
              <span className={cn("size-3 rounded-[4px]", c)} /> {l}
            </li>
          ))}
        </ul>
      </div>
      {g.nodes.length ? (
        <DependencyGraph graph={g} focus={focus} />
      ) : (
        <Empty title="No drawing here" />
      )}
      <details className="border-t border-line px-5 py-4 text-[13.5px]">
        <summary className="font-medium">Read as a list</summary>
        <ul className="mt-3 grid gap-1.5">
          {g.edges.map((e) => {
            const [f, t] = [g.nodes.find((n) => n.id === e.from)!, g.nodes.find((n) => n.id === e.to)!];
            return (
              <li key={e.from + e.to}>
                <Link href={`/drawings/${t.id}`} className="font-medium hover:underline">{t.label}</Link> needs <Link href={`/drawings/${f.id}`} className="font-medium hover:underline">{f.label}</Link> <span className="text-muted">({f.done ? "ready" : STATUS_LABEL[f.status].toLowerCase()})</span>
              </li>
            );
          })}
        </ul>
      </details>
    </Card>
  );
}

async function Bottlenecks({ a }: { a: A }) {
  const list = await bottlenecks(a, 25);
  const w = a.settings.riskWeights;
  return (
    <div className="grid items-start gap-3 lg:grid-cols-[1fr_330px]">
      <Card>
        <CardHead title="Resolve in this order" note="Only items that can move now. Blocked work is counted under the drawing that blocks it." />
        {list.length ? (
          <ol className="divide-y divide-line">
            {list.map((b) => (
              <li key={b.id} className="grid gap-x-5 gap-y-3 py-4 first:pt-0 sm:grid-cols-[52px_1fr_auto]">
                <Badge tone={b.level === "critical" ? "overdue" : b.level === "high" ? "pending" : "neutral"} className="tabular h-11 w-12 justify-center text-base">
                  {b.score}
                </Badge>
                <div className="min-w-0">
                  <Link href={`/drawings/${b.id}`} className="font-medium hover:underline">
                    {b.explanation}
                  </Link>
                  <p className="text-[13px] text-muted">
                    {b.title}. With {b.owner ?? "nobody"}. Next: {b.next.toLowerCase()}.{b.delayReason && ` Reason given: ${b.delayReason}.`}
                  </p>
                  <p className="mt-2 flex flex-wrap gap-1.5">
                    {b.factors.map((f) => (
                      <Badge key={f.label}>
                        {f.label} <span className="tabular text-muted">+{f.points}</span>
                      </Badge>
                    ))}
                  </p>
                  {b.direct.length > 0 && (
                    <p className="mt-2 text-[13px] text-muted">
                      Waiting directly:{" "}
                      {b.direct.map((d, i) => (
                        <span key={d.id}>
                          {i > 0 && ", "}
                          <Link href={`/drawings/${d.id}`} className="underline hover:text-ink">
                            {d.label}
                          </Link>
                        </span>
                      ))}
                      {b.downstream > b.direct.length && `. ${b.downstream} in total further down`}
                    </p>
                  )}
                </div>
                {a.role === "pm" && b.ownerId !== a.userId && <FollowUpButton id={b.id} owner={b.owner} />}
              </li>
            ))}
          </ol>
        ) : (
          <Empty title="No bottleneck right now" />
        )}
      </Card>
      <Card>
        <CardHead title="How the score works" />
        <p className="text-[13.5px] text-muted">The score is the sum of these points, up to 100. It is calculated from the register, never estimated by AI. The Project Manager can change the points in Settings.</p>
        <dl className="tabular mt-4 grid gap-2 text-[13.5px]">
          {(
            [
              ["Each day overdue, up to 7", w.overduePerDay],
              ["Each drawing waiting for it, up to 6", w.perDependent],
              ["Not acknowledged in time", w.ackDelay],
              ["Review longer than agreed", w.reviewStage],
              ["High priority", w.priority],
              ["Critical priority", w.priority * 1.5],
              ["Deadline within 2 days", w.dueSoon],
              ["Each open site query, up to 2", w.openRfi],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4">
              <dt>{k}</dt>
              <dd className="font-medium">+{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-[13px] text-muted">50 or more is critical, 25 or more is high. This is not a critical-path schedule: no activity durations are calculated.</p>
        <p className="mt-3 text-[13px] text-muted">{plural(OPEN_DESIGN.length, "stage")} count as open work. {(Object.keys(DISCIPLINE_LABEL) as Discipline[]).map((d) => DISCIPLINE_LABEL[d]).join(", ")} are included.</p>
      </Card>
    </div>
  );
}
