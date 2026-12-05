import { and, asc, eq, gte, sql } from "drizzle-orm";
import { CircleCheck, FileSpreadsheet, FileText, MessageSquareWarning, Octagon, Plus, Send, Upload } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AckButton, ProgressControl } from "@/components/site/controls";
import { Coordination } from "@/components/dashboard/insight";
import { Hero } from "@/components/dashboard/hero";
import { TrendChart } from "@/components/dashboard/trend-chart-lazy";
import { ItemList, nextDeadline, Packages, ProgressSummary, QueryList, Receipts, ResolveFirst, series, StatCard, ToDo, Workload } from "@/components/dashboard/widgets";
import { RegisterTable } from "@/components/register/mini-table";
import { Badge, Card, CardHead, Empty, LinkButton, More, Notice } from "@/components/ui";
import { type Actor } from "@/server/auth/session";
import { byDiscipline, metrics, myReferences, pendingReceipts, pickItems, trends, upcoming, workload } from "@/server/dashboard";
import { db, meetings, projects, rfis, users } from "@/server/db";
import { bottlenecks } from "@/server/insights";
import { openActions } from "@/server/meetings";
import { pageActor } from "@/server/page";
import { listRegister, registerQuery } from "@/server/register";
import { visibleRfis } from "@/server/rfis";
import { listTransmittals } from "@/server/transmittals";
import { ROLE_LABEL, revLabel, SERVICES } from "@/lib/domain";
import { dueText, fmtDate, fmtDateTime, plural, since, todayIn } from "@/lib/time";

export const metadata: Metadata = { title: "Overview" };

export default async function Overview() {
  const a = await pageActor();
  if (a.role === "pm") return <ProjectManager a={a} />;
  if (a.role === "architect") return <Architect a={a} />;
  if (a.role === "contractor") return <Contractor a={a} />;
  return <Consultant a={a} />;
}

const crumb = (a: Actor) => `Project overview / ${a.name}, ${ROLE_LABEL[a.role]}`;
async function place(a: Actor) {
  const [p] = await db.select({ location: projects.location, phase: projects.phase }).from(projects).where(eq(projects.id, a.projectId));
  return [p?.location, p?.phase].filter(Boolean).join(", ");
}
const openQueries = (a: Actor, limit = 5) =>
  db
    .select({ id: rfis.id, number: rfis.number, subject: rfis.subject, dueDate: rfis.dueDate, who: users.name, priority: rfis.priority })
    .from(rfis)
    .leftJoin(users, eq(users.id, rfis.assigneeId))
    .where(and(visibleRfis(a), sql`${rfis.status} not in ('accepted','closed')`))
    .orderBy(asc(rfis.dueDate))
    .limit(limit);
const mine = (a: Actor, o = {}) => listRegister(a, registerQuery.parse({ owner: "me", flag: "open", sort: "due", size: 6, ...o }));

async function ProjectManager({ a }: { a: Actor }) {
  const [m, w, d, t, top, reg, soon, receipts, queries, [next], todo, openCount, where] = await Promise.all([
    metrics(a),
    workload(a),
    byDiscipline(a),
    trends(a),
    bottlenecks(a, 5),
    listRegister(a, registerQuery.parse({ sort: "due", size: 6 })),
    upcoming(a, 6),
    pendingReceipts(a, 6),
    openQueries(a),
    db.select().from(meetings).where(and(eq(meetings.projectId, a.projectId), eq(meetings.status, "scheduled"), gte(meetings.scheduledAt, new Date()))).orderBy(asc(meetings.scheduledAt)).limit(1),
    pickItems(a, { owner: "me", status: "final_locked,awaiting_issue,waiting_info", sort: "waiting" }, 5),
    db.execute<{ n: number }>(sql`select count(*)::int as n from work_items where project_id = ${a.projectId} and status in ('awaiting_ack','assigned','in_progress','waiting_info','awaiting_review','under_review','changes_requested','resubmitted')`),
    place(a),
  ]);
  const today = todayIn(a.tz);
  return (
    <>
      <Hero crumb={crumb(a)} title={a.projectName} note={`${where}, ${nextDeadline(m)}`}>
        <ProgressSummary m={m} />
        <div className="mt-6 flex flex-wrap gap-2">
          <LinkButton href="/drawings?new=1">
            <Plus /> New work item
          </LinkButton>
          <LinkButton href="/drawings/import" variant="secondary">
            <FileSpreadsheet /> Import Excel
          </LinkButton>
          <LinkButton href="/reports" variant="secondary">
            <FileText /> Report
          </LinkButton>
        </div>
      </Hero>
      <div className="stagger grid gap-3 lg:grid-cols-12">
        <div className="grid grid-cols-2 gap-3 lg:col-span-3 lg:grid-cols-1">
          <StatCard label="Total drawings" value={m.drawings} note={`${m.items} work items`} href="/drawings" trend={series(t, "total")} />
          <StatCard label="Overdue items" value={m.overdue} note={`${m.blocked} more blocked`} href="/drawings?flag=overdue" trend={series(t, "overdue")} tone={m.overdue ? "alert" : undefined} />
        </div>
        <div className="lg:col-span-4">
          <Workload rows={w} />
        </div>
        <div className="lg:col-span-5">
          <Packages rows={d} />
        </div>
        <div className="grid grid-cols-2 gap-3 lg:col-span-12 lg:grid-cols-4">
          <StatCard label="Waiting for review" value={m.inReview} href="/reviews" trend={series(t, "in_review")} />
          <StatCard label="Approved" value={m.approved} note={`${m.toIssue} ready to issue`} href="/drawings?status=awaiting_issue,final_locked" trend={series(t, "approved")} />
          <StatCard label="Average time held" value={m.waitingDays === null ? "0" : m.waitingDays.toFixed(1)} note="days with the present person" href="/reports?type=waiting" />
          <StatCard label="Receipt overdue" value={m.unacknowledged} note={`not acknowledged in ${a.settings.ackSlaHours} h`} href="/drawings?flag=unacknowledged" />
        </div>
        <div className="lg:col-span-8">
          <Card className="h-full">
            <CardHead title="Drawing register" note="Most urgent first" action={<More href="/drawings">Open register</More>} />
            <RegisterTable rows={reg.rows} today={today} />
          </Card>
        </div>
        <div className="lg:col-span-4">
          <Coordination a={a} m={m} open={openCount.rows[0]!.n} top={top} agenda={next ? { link: `/meetings/${next.id}`, points: next.agenda.length } : null} />
        </div>
        <div className="lg:col-span-7">
          <ResolveFirst list={top} />
        </div>
        <div className="lg:col-span-5">
          <ToDo items={todo} today={today} title="Waiting for you" empty="Nothing waits for you." href="/drawings?owner=me&flag=open" />
        </div>
        <div className="lg:col-span-5">
          <Card className="h-full">
            <CardHead title="Drawing movement" note="Per week, last 8 weeks" action={<More href="/impact">Impact</More>} />
            <TrendChart data={t} />
          </Card>
        </div>
        <div className="lg:col-span-4">
          <ItemList title="Next deadlines" items={soon} today={today} empty="No deadline in the next 2 weeks." href="/drawings?sort=due" more="View all" className="h-full" />
        </div>
        <div className="lg:col-span-3">
          <Receipts rows={receipts} />
        </div>
        <div className="lg:col-span-7">
          <QueryList rows={queries} today={today} />
        </div>
        <div className="lg:col-span-5">
          <Card className="flex h-full flex-col justify-between gap-6 bg-ink text-white">
            <div>
              <h2 className="text-[15px] font-semibold">Next coordination meeting</h2>
              <p className="mt-3 text-[22px] leading-snug font-medium">{next ? fmtDateTime(next.scheduledAt, a.tz) : "Not scheduled"}</p>
              <p className="mt-1 text-white/65">{next ? (next.agenda.length ? `${plural(next.agenda.reduce((n, s) => n + s.items.length, 0), "point")} on the agenda` : "The agenda is prepared automatically a day before") : "Schedule one to get an automatic agenda"}</p>
            </div>
            <LinkButton href={next ? `/meetings/${next.id}` : "/meetings"} variant="sand" className="self-start">
              {next ? "Open agenda" : "Schedule"}
            </LinkButton>
          </Card>
        </div>
      </div>
    </>
  );
}

async function Architect({ a }: { a: Actor }) {
  const [m, reviews, own, corrections, soon, top, queries, where, actions] = await Promise.all([
    metrics(a),
    mine(a, { flag: "review", sort: "waiting", size: 6 }),
    listRegister(a, registerQuery.parse({ owner: "me", discipline: "ARC", status: "awaiting_ack,assigned,in_progress,waiting_info,changes_requested", sort: "due", size: 6 })),
    pickItems(a, { status: "changes_requested", sort: "waiting" }, 5),
    upcoming(a, 6),
    bottlenecks(a, 4),
    openQueries(a, 4),
    place(a),
    openActions(a, 4),
  ]);
  const today = todayIn(a.tz);
  const revised = reviews.rows.filter((r) => r.status === "resubmitted").length;
  return (
    <>
      <Hero crumb={crumb(a)} title={a.projectName} note={`${where}, ${nextDeadline(m)}`}>
        <ProgressSummary m={m} />
        <div className="mt-6 flex flex-wrap gap-2">
          <LinkButton href="/reviews">
            <CircleCheck /> Open review queue
          </LinkButton>
          <LinkButton href="/drawings/upload" variant="secondary">
            <Upload /> Upload drawings
          </LinkButton>
        </div>
      </Hero>
      <div className="stagger grid gap-3 lg:grid-cols-12">
        <div className="grid grid-cols-2 gap-3 lg:col-span-12 lg:grid-cols-4">
          <StatCard label="Waiting for your review" value={reviews.total} note={revised ? `${revised} corrected and resubmitted` : undefined} href="/reviews" />
          <StatCard label="Your drawings to prepare" value={own.total} href="/drawings?owner=me&discipline=ARC" />
          <StatCard label="With others for correction" value={m.corrections} href="/drawings?flag=corrections" />
          <StatCard label="Overdue in the project" value={m.overdue} href="/drawings?flag=overdue" tone={m.overdue ? "alert" : undefined} />
        </div>
        <div className="lg:col-span-7">
          <ToDo items={reviews.rows} total={reviews.total} today={today} title="Review these first" empty="No drawing is waiting for your review." href="/reviews" />
        </div>
        <div className="lg:col-span-5">
          <ResolveFirst list={top} />
        </div>
        <div className="lg:col-span-7">
          <ToDo items={own.rows} total={own.total} today={today} title="Your architectural drawings" empty="You have no drawing to prepare." href="/drawings?owner=me&discipline=ARC" />
        </div>
        <div className="lg:col-span-5">
          <ItemList title="Corrections you asked for" items={corrections} today={today} empty="No open correction." href="/drawings?flag=corrections" className="h-full" />
        </div>
        <div className="lg:col-span-7">
          <ItemList title="Next deadlines in the project" items={soon} today={today} empty="No deadline in the next 2 weeks." className="h-full" />
        </div>
        <div className="grid content-start gap-3 lg:col-span-5">
          <QueryList rows={queries} today={today} />
          <ActionCard rows={actions} today={today} />
        </div>
      </div>
    </>
  );
}

async function Consultant({ a }: { a: Actor }) {
  const mep = a.role === "mep";
  const disc = mep ? "MEP" : "STR";
  const own = (o: object, n = 6) => pickItems(a, { discipline: disc, ...o }, n);
  const [m, todo, d, refs, corrections, info, review, blocked, queries, where, late, actions] = await Promise.all([
    metrics(a),
    mine(a),
    byDiscipline(a),
    myReferences(a),
    own({ status: "changes_requested", sort: "due" }, 5),
    own({ status: "waiting_info", sort: "waiting" }, 5),
    own({ flag: "review", sort: "waiting" }, 5),
    own({ flag: "blocked", sort: "due" }, 5),
    openQueries(a, 4),
    place(a),
    listRegister(a, registerQuery.parse({ discipline: disc, flag: "overdue", size: 5 })),
    openActions(a, 4),
  ]);
  const today = todayIn(a.tz);
  const packages = d.filter((x) => x.discipline === disc);
  const total = packages.reduce((s, x) => ({ drawings: s.drawings + x.drawings, approved: s.approved + x.approved }), { drawings: 0, approved: 0 });
  const fresh = refs.filter((r) => !r.acknowledged_at).length;
  return (
    <>
      <Hero crumb={crumb(a)} title={mep ? "MEP services" : "Structural"} note={`${a.projectName}, ${where}`}>
        <ProgressSummary m={{ ...m, ...total, inReview: review.length, remaining: total.drawings - total.approved - review.length }} label={`${mep ? "MEP" : "Structural"} drawings approved`} />
        <div className="mt-6 flex flex-wrap gap-2">
          <LinkButton href="/drawings/upload">
            <Upload /> Upload drawings
          </LinkButton>
          <LinkButton href="/drawings?owner=me&flag=open" variant="secondary">
            My work
          </LinkButton>
          <LinkButton href="/queries?new=1" variant="secondary">
            <MessageSquareWarning /> Report an issue
          </LinkButton>
        </div>
      </Hero>
      <div className="stagger grid gap-3 lg:grid-cols-12">
        <div className="grid grid-cols-2 gap-3 lg:col-span-12 lg:grid-cols-4">
          <StatCard label="Waiting for you" value={todo.total} href="/drawings?owner=me&flag=open" />
          <StatCard label="Overdue" value={late.total} href={`/drawings?discipline=${disc}&flag=overdue`} tone={late.total ? "alert" : undefined} />
          <StatCard label="To correct" value={corrections.length} href={`/drawings?discipline=${disc}&flag=corrections`} />
          <StatCard label="New references" value={fresh} note="not acknowledged yet" href="#references" />
        </div>
        <div className="lg:col-span-8">
          <ToDo items={todo.rows} total={todo.total} today={today} href="/drawings?owner=me&flag=open" />
        </div>
        <div className="grid content-start gap-3 lg:col-span-4">
          {mep && (
            <Card>
              <CardHead title="Service packages" />
              <ul className="grid gap-4">
                {packages.filter((p) => p.service).map((p) => (
                  <li key={p.service}>
                    <Link href={`/drawings?discipline=MEP&service=${p.service}`} className="block hover:underline">
                      <span className="mb-1.5 flex justify-between text-[13.5px]">
                        {SERVICES[p.service as keyof typeof SERVICES]}
                        <span className="tabular text-muted">
                          {p.approved} of {p.drawings} approved{p.overdue > 0 && <span className="text-overdue-ink">, {p.overdue} overdue</span>}
                        </span>
                      </span>
                      <span className="block h-2.5 overflow-hidden rounded-full bg-fill">
                        <span className="block h-full origin-left animate-grow rounded-full bg-ink" style={{ width: `${(p.approved / p.drawings) * 100}%` }} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card id="references">
            <CardHead title="Reference drawings for you" />
            {refs.length ? (
              <ul className="-mx-2">
                {refs.map((r) => (
                  <li key={r.handoff_id}>
                    <Link href={`/drawings/${r.id}`} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-workspace">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{r.title}</span>
                        <span className="block truncate text-xs text-muted">
                          {r.label} {r.revision === null ? "" : revLabel(r.revision)}
                        </span>
                      </span>
                      {r.acknowledged_at ? <span className="text-xs text-muted">{fmtDate(r.sent_at, a.tz)}</span> : <Badge tone="pending">New</Badge>}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-center text-[13px] text-muted">Nothing shared with you yet.</p>
            )}
          </Card>
        </div>
        <div className="lg:col-span-4">
          <ItemList title="Corrections to make" items={corrections} today={today} empty="No correction requested." className="h-full" />
        </div>
        <div className="lg:col-span-4">
          <ItemList title="Held up by another drawing" items={blocked} today={today} show="next" empty="Nothing is held up." href={`/drawings?discipline=${disc}&flag=blocked`} className="h-full" />
        </div>
        <div className="lg:col-span-4">
          <ItemList title="With the reviewer" items={review} today={today} empty="Nothing is being reviewed." href="/reviews" className="h-full" />
        </div>
        <div className="lg:col-span-6">
          <ItemList title="Waiting for information" items={info} today={today} empty="No information is missing." className="h-full" />
        </div>
        <div className="grid content-start gap-3 lg:col-span-6">
          <QueryList rows={queries} today={today} title="Site queries for you" />
          <ActionCard rows={actions} today={today} />
        </div>
      </div>
    </>
  );
}

async function Contractor({ a }: { a: Actor }) {
  const [list, work, issued, queries, where] = await Promise.all([listTransmittals(a, 1, 30), listRegister(a, registerQuery.parse({ flag: "site", sort: "updated", size: 50 })), listRegister(a, registerQuery.parse({ size: 1 })), openQueries(a, 5), place(a)]);
  const today = todayIn(a.tz);
  const pending = list.rows.filter((t) => t.myAckPending);
  const stop = work.rows.filter((r) => r.executionHold);
  const running = work.rows.filter((r) => r.status === "execution" && !r.executionHold);
  const ready = work.rows.filter((r) => r.status === "issued" && !r.executionHold);
  return (
    <>
      <Hero crumb={crumb(a)} title="Site" note={`${a.projectName}, ${where}`}>
        <div className="mt-6 flex flex-wrap gap-2">
          <LinkButton href="/queries?new=1" size="lg">
            <MessageSquareWarning /> Raise a site query
          </LinkButton>
          <LinkButton href="/drawings" variant="secondary" size="lg">
            Current drawings
          </LinkButton>
        </div>
      </Hero>
      {stop.length > 0 && (
        <Notice tone="overdue" icon={Octagon} className="mb-3">
          <p className="font-semibold">Stop. Do not build from {stop.length === 1 ? "this drawing" : "these drawings"}</p>
          <ul>
            {stop.map((s) => (
              <li key={s.id}>
                <Link href={`/drawings/${s.id}`} className="underline">
                  {s.label}, {s.title}
                </Link>
              </li>
            ))}
          </ul>
        </Notice>
      )}
      <div className="stagger grid gap-3 lg:grid-cols-12">
        <div className="grid grid-cols-2 gap-3 lg:col-span-12 lg:grid-cols-4">
          <StatCard label="To acknowledge" value={pending.length} href="/transmittals" tone={pending.length ? "alert" : undefined} />
          <StatCard label="Being built" value={running.length} href="/drawings?status=execution" />
          <StatCard label="Ready to start" value={ready.length} href="/drawings?status=issued" />
          <StatCard label="Drawings issued to you" value={issued.total} href="/drawings" />
        </div>
        <div className="lg:col-span-5">
          <Card className="h-full">
            <CardHead title="New drawings to acknowledge" note="Confirm that you received them" />
            {pending.length ? (
              <ul className="grid gap-2.5">
                {pending.slice(0, 6).map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-workspace p-4">
                    <Link href={`/transmittals/${t.id}`} className="min-w-0 flex-1 basis-40">
                      <span className="block font-semibold">{t.number}</span>
                      <span className="block text-[13px] text-muted">
                        {plural(t.drawings, "drawing")}, {since(t.issuedAt)} ago
                      </span>
                    </Link>
                    <AckButton url={`/api/transmittals/${t.id}`} />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon={CircleCheck} title="All received drawings are acknowledged" />
            )}
          </Card>
        </div>
        <div className="lg:col-span-7">
          <Card className="h-full">
            <CardHead title="Work in progress" action={<More href="/drawings?status=execution">View all</More>} />
            {running.length ? (
              <ul className="divide-y divide-line">
                {running.slice(0, 6).map((r) => (
                  <li key={r.id} className="py-3.5 first:pt-0 last:pb-0">
                    <Link href={`/drawings/${r.id}`} className="mb-2 block hover:underline">
                      <span className="block font-medium">{r.title}</span>
                      <span className="text-xs text-muted">
                        {r.label} {r.releasedRevision === null ? "" : revLabel(r.releasedRevision)}
                      </span>
                    </Link>
                    <ProgressControl id={r.id} value={r.progress} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-6 text-center text-[13px] text-muted">No work has been started.</p>
            )}
          </Card>
        </div>
        <div className="lg:col-span-7">
          <ItemList title="Ready to start" items={ready.slice(0, 8)} today={today} show="next" empty="Nothing new to start." href="/drawings?status=issued" className="h-full" />
        </div>
        <div className="lg:col-span-5">
          <QueryList rows={queries} today={today} title="Your open queries" />
        </div>
      </div>
    </>
  );
}

function ActionCard({ rows, today }: { rows: Awaited<ReturnType<typeof openActions>>; today: string }) {
  if (!rows.length) return null;
  return (
    <Card>
      <CardHead title="Your meeting actions" action={<Send className="size-4 text-muted" />} />
      <ul className="-mx-2">
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={`/meetings/${r.meetingId}`} className="flex gap-3 rounded-xl px-2 py-2 hover:bg-workspace">
              <span className="flex-1">{r.body}</span>
              <span className="shrink-0 text-[13px] text-muted">{dueText(r.dueDate, today)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
