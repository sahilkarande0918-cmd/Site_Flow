import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { SheetArt } from "@/components/art";
import { Avatar, Badge, Bar, Card, CardHead, Empty, More, SegmentBar, StatusBadge } from "@/components/ui";
import { cn } from "@/lib/cn";
import { type Discipline, DISCIPLINE_LABEL, type Role, ROLE_SHORT, revLabel } from "@/lib/domain";
import { dueText, fmtDay, plural, since } from "@/lib/time";
import type { Metrics, Trend } from "@/server/dashboard";
import type { Bottleneck } from "@/server/insights";
import type { ItemRow } from "@/server/register";

/** Approved, in review and remaining, in the same black, champagne and grey as the reference. */
export function ProgressSummary({ m, label = "Drawing approval progress" }: { m: Metrics; label?: string }) {
  const pct = m.drawings ? Math.round((m.approved / m.drawings) * 100) : 0;
  return (
    <div className="mt-6 max-w-[640px]">
      <p className="mb-2 flex justify-between text-sm">
        <span>{label}</span>
        <span className="tabular font-semibold">{pct}%</span>
      </p>
      <SegmentBar
        segments={[
          { value: m.approved, className: "bg-ink", label: "approved" },
          { value: m.inReview, className: "bg-sand", label: "in review" },
          { value: m.remaining, className: "bg-transparent", label: "remaining" },
        ]}
      />
      <p className="tabular mt-2 text-[13px] text-muted">
        {m.approved} approved, {m.inReview} in review, {m.remaining} remaining
      </p>
    </div>
  );
}

/** Eight weeks of one figure, newest in black. */
function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  return (
    <span className="flex h-11 items-end gap-1" aria-hidden>
      {values.slice(-6).map((v, i, a) => (
        <span key={i} className={cn("w-[7px] origin-bottom rounded-[3px]", i === a.length - 1 ? "bg-ink" : "bg-[#cbc9c2]")} style={{ height: `${Math.max(12, (v / max) * 100)}%` }} />
      ))}
    </span>
  );
}
export function StatCard({ label, value, href, note, trend, tone }: { label: string; value: ReactNode; href: string; note?: string; trend?: number[]; tone?: "alert" }) {
  return (
    <Link href={href} className="group flex min-h-[124px] flex-col justify-between rounded-card bg-card p-5 transition-colors hover:bg-[#fffdf9]">
      <span className="flex items-start justify-between text-[14px] font-medium">
        {label}
        <ArrowUpRight className="size-4 text-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      </span>
      <span className="flex items-end justify-between gap-3">
        <span>
          <span className={cn("tabular block text-[34px] leading-none font-medium tracking-tight", tone === "alert" && "text-overdue-ink")}>{value}</span>
          {note && <span className="mt-1.5 block text-xs text-muted">{note}</span>}
        </span>
        {trend && <Spark values={trend} />}
      </span>
    </Link>
  );
}
export const series = (t: Trend, k: "total" | "overdue" | "in_review" | "approved") => t.map((w) => w[k]);

export function Workload({ rows }: { rows: { role: Role; open: number; overdue: number; waiting_days: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.open));
  return (
    <Card className="h-full">
      <CardHead title="Team workload" note="Items waiting for each team now" action={<More href="/reports?type=workload">Report</More>} />
      <ul className="grid gap-3.5">
        {rows.map((r, i) => (
          <li key={r.role}>
            <p className="mb-1.5 flex justify-between text-[13.5px]">
              <span>{ROLE_SHORT[r.role]}</span>
              <span className="tabular text-muted">
                {r.open}
                {r.overdue > 0 && <span className="text-overdue-ink">, {r.overdue} overdue</span>}
              </span>
            </p>
            <Bar value={r.open} max={max} tone={i % 3 === 2 ? "sand" : "ink"} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function Packages({ rows }: { rows: { discipline: Discipline; drawings: number; approved: number; overdue: number }[] }) {
  const sum = (d: Discipline) => rows.filter((r) => r.discipline === d).reduce((a, r) => ({ n: a.n + r.drawings, ok: a.ok + r.approved, late: a.late + r.overdue }), { n: 0, ok: 0, late: 0 });
  const list = (Object.keys(DISCIPLINE_LABEL) as Discipline[]).map((d) => ({ d, ...sum(d) })).filter((x) => x.n);
  return (
    <Card className="h-full">
      <CardHead title="Active work packages" action={<More href="/drawings">Register</More>} />
      <ul className="grid grid-cols-3 gap-3">
        {list.map(({ d, n, ok, late }) => (
          <li key={d}>
            <Link href={`/drawings?discipline=${d}`} className="group block">
              <SheetArt discipline={d} className="aspect-square max-h-48 w-full" />
              <span className="mt-2.5 block truncate text-[14px] font-semibold">{DISCIPLINE_LABEL[d]}</span>
              <span className="tabular block text-xs text-muted">
                {ok} of {n} approved
              </span>
              {late > 0 && <span className="tabular block text-xs text-overdue-ink">{late} overdue</span>}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function Donut({ value, label }: { value: number; label: string }) {
  const c = 2 * Math.PI * 42;
  return (
    <svg viewBox="0 0 112 112" className="size-[124px] shrink-0" role="img" aria-label={`${value}% ${label}`}>
      <circle cx="56" cy="56" r="42" fill="none" stroke="#e6e4de" strokeWidth="15" />
      <circle cx="56" cy="56" r="42" fill="none" stroke="var(--color-sand)" strokeWidth="15" strokeDasharray={`${(c * value) / 100} ${c}`} transform="rotate(-90 56 56)" />
      <text x="56" y="58" textAnchor="middle" fontSize="21" fontWeight="500" fill="currentColor">
        {value}%
      </text>
      <text x="56" y="71" textAnchor="middle" fontSize="8.5" fill="var(--color-muted)">
        {label}
      </text>
    </svg>
  );
}

export function ItemList({ title, note, items, today, empty, href, more, show = "owner", className }: { title: string; note?: string; items: ItemRow[]; today: string; empty: string; href?: string; more?: string; show?: "owner" | "next"; className?: string }) {
  return (
    <Card className={className}>
      <CardHead title={title} note={note} action={href && <More href={href}>{more}</More>} />
      {items.length ? (
        <ul className="-mx-2">
          {items.map((i) => (
            <li key={i.id}>
              <Link href={`/drawings/${i.id}`} className="flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-workspace">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{i.title}</span>
                  <span className="block truncate text-xs text-muted">
                    {i.label}
                    {i.latestRevision !== null && ` ${revLabel(i.latestRevision)}`}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className={cn("block text-[13px]", i.overdue ? "font-medium text-overdue-ink" : "")}>{i.dueDate && !i.approvedAt ? dueText(i.dueDate, today) : since(i.ownerSince)}</span>
                  <span className="block max-w-44 truncate text-xs text-muted">{show === "next" ? i.next : (i.owner ?? "Nobody")}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-[13px] text-muted">{empty}</p>
      )}
    </Card>
  );
}

/** The most important block for every role: what this person has to do, in order. */
export function ToDo({ items, today, title = "What you need to do now", empty = "Nothing is waiting for you.", total, href }: { items: ItemRow[]; today: string; title?: string; empty?: string; total?: number; href?: string }) {
  return (
    <Card className="h-full p-0">
      <div className="px-5 pt-5">
        <CardHead title={title} className="mb-1" action={href && <More href={href}>{total && total > items.length ? `All ${total}` : "View all"}</More>} />
      </div>
      {items.length ? (
        <ul className="divide-y divide-line">
          {items.map((i) => (
            <li key={i.id}>
              <Link href={`/drawings/${i.id}`} className="group grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-5 py-3.5 transition-colors last:rounded-b-card hover:bg-workspace sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto]">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{i.next}</span>
                  <span className="block truncate text-[13px] text-muted">
                    {i.label}, {i.title}
                  </span>
                </span>
                <span className="hidden flex-wrap items-center gap-1.5 sm:flex">
                  <StatusBadge status={i.status} />
                  {i.blocked && <Badge>Waits for another drawing</Badge>}
                </span>
                <span className={cn("text-right text-[13px]", i.overdue ? "font-medium text-overdue-ink" : "text-muted")}>{i.dueDate && !i.approvedAt ? dueText(i.dueDate, today) : `${since(i.ownerSince)}`}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title={empty} />
      )}
    </Card>
  );
}

const LEVEL = { critical: "overdue", high: "pending", watch: "neutral" } as const;
export function ResolveFirst({ list }: { list: Bottleneck[] }) {
  return (
    <Card className="h-full">
      <CardHead title="Resolve first" note="Ranked by delay, waiting work and priority" action={<More href="/workflow?tab=bottlenecks">How it is scored</More>} />
      {list.length ? (
        <ol className="grid gap-1">
          {list.map((b) => (
            <li key={b.id}>
              <Link href={`/drawings/${b.id}`} className="-mx-2 flex gap-3 rounded-xl px-2 py-2.5 hover:bg-workspace">
                <Badge tone={LEVEL[b.level as keyof typeof LEVEL]} className="tabular mt-0.5 h-fit min-w-9 justify-center" title="Risk score out of 100">
                  {b.score}
                </Badge>
                <span className="min-w-0">
                  <span className="block font-medium">{b.explanation}</span>
                  <span className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
                    {b.owner && <Avatar name={b.owner} size={18} />} {b.owner}. {b.next}
                    {b.delayReason && `. ${b.delayReason}`}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <p className="py-6 text-center text-[13px] text-muted">No bottleneck right now.</p>
      )}
    </Card>
  );
}

export function Receipts({ rows }: { rows: { kind: string; link: string; label: string; person: string; sent_at: string }[] }) {
  return (
    <Card className="h-full">
      <CardHead title="Receipt not confirmed" note="Sent, but not acknowledged yet" />
      {rows.length ? (
        <ul className="-mx-2">
          {rows.map((r, i) => (
            <li key={i}>
              <Link href={r.link} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-workspace">
                <Avatar name={r.person} size={30} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{r.label}</span>
                  <span className="block text-xs text-muted">{r.person}</span>
                </span>
                <span className="text-[13px] text-muted">{since(r.sent_at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-[13px] text-muted">Everything sent has been acknowledged.</p>
      )}
    </Card>
  );
}

export function QueryList({ rows, today, title = "Open site queries" }: { rows: { id: string; number: string; subject: string; dueDate: string | null; who: string | null; priority: string }[]; today: string; title?: string }) {
  return (
    <Card>
      <CardHead title={title} action={<More href="/queries">View all</More>} />
      {rows.length ? (
        <ul className="-mx-2">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/queries/${r.id}`} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-workspace">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{r.subject}</span>
                  <span className="block text-xs text-muted">
                    {r.number}, {r.who ?? "not assigned"}
                  </span>
                </span>
                <span className={cn("shrink-0 text-[13px]", r.dueDate && r.dueDate < today ? "font-medium text-overdue-ink" : "text-muted")}>{dueText(r.dueDate, today)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-[13px] text-muted">No open query.</p>
      )}
    </Card>
  );
}
export const nextDeadline = (m: Metrics) => (m.nextDue ? `next deadline ${fmtDay(m.nextDue)}` : "no upcoming deadline");
export const itemsWord = (n: number) => plural(n, "item");
