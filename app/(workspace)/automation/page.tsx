import { and, desc, eq, isNull, or, type SQL, sql } from "drizzle-orm";
import { CircleCheck, Clock, Mail, TriangleAlert, Zap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { RetryButton, RunDemo } from "@/components/automation/controls";
import { Badge, Card, CardHead, Empty, LinkButton, Notice, PageHead, TabLinks } from "@/components/ui";
import type { Tone } from "@/lib/domain";
import { fmtDateTime, plural, since } from "@/lib/time";
import { automationRuns, db, deliveries, jobs, users, workItems } from "@/server/db";
import { channels } from "@/server/email";
import { env } from "@/server/env";
import { flat, pageActor, type Search } from "@/server/page";

export const metadata: Metadata = { title: "Automation" };
const JOB: Record<string, string> = { ack: "Acknowledgement reminder", due: "Deadline approaching", due_today: "Due today", overdue: "Overdue escalation", review: "Review waiting", ref_ack: "Reference not acknowledged", tr_ack: "Issued drawing not acknowledged", agenda: "Prepare meeting agenda", project_summary: "Project summary", digest: "Daily email digest" };
const JOB_TONE: Record<string, Tone> = { pending: "neutral", running: "pending", done: "approved", skipped: "neutral", failed: "overdue", cancelled: "neutral" };
const MAIL_TONE: Record<string, Tone> = { pending: "pending", sending: "pending", sent: "approved", captured: "neutral", simulated: "neutral", failed: "overdue" };
const MAIL: Record<string, string> = { pending: "Waiting", sending: "Sending", sent: "Sent", captured: "Captured, not sent", simulated: "Simulated, not sent", failed: "Failed" };

export default async function Automation({ searchParams }: { searchParams: Search }) {
  const a = await pageActor("pm");
  const tab = ["log", "email", "runs"].includes((await flat(searchParams)).tab ?? "") ? (await flat(searchParams)).tab! : "next";
  const inProject = eq(jobs.projectId, a.projectId);
  const [counts, mail, rows, log, emails, runs] = await Promise.all([
    db.select({ s: jobs.status, n: sql<number>`count(*)::int` }).from(jobs).where(inProject).groupBy(jobs.status),
    db.select({ s: deliveries.status, n: sql<number>`count(*)::int` }).from(deliveries).where(eq(deliveries.projectId, a.projectId)).groupBy(deliveries.status),
    tab === "next" ? jobRows(and(inProject, eq(jobs.status, "pending")), jobs.runAt) : [],
    tab === "log" ? jobRows(and(inProject, sql`${jobs.status} <> 'pending'`), sql`${jobs.status} = 'failed' desc, ${jobs.finishedAt} desc nulls first`) : [],
    tab === "email" ? db.select({ d: deliveries, who: users.name }).from(deliveries).innerJoin(users, eq(users.id, deliveries.userId)).where(eq(deliveries.projectId, a.projectId)).orderBy(desc(deliveries.createdAt)).limit(100) : [],
    tab === "runs" ? db.select().from(automationRuns).where(or(eq(automationRuns.projectId, a.projectId), isNull(automationRuns.projectId))).orderBy(desc(automationRuns.startedAt)).limit(50) : [],
  ]);
  const n = (s: string) => counts.find((c) => c.s === s)?.n ?? 0;
  const failed = n("failed") + (mail.find((x) => x.s === "failed")?.n ?? 0);
  const s = a.settings;
  return (
    <>
      <PageHead title="Automation" note="Reminders run on the server, whether or not anyone has SiteFlow open.">
        <LinkButton href="/settings?tab=reminders" variant="secondary">
          Change the rules
        </LinkButton>
        {env.DEMO_MODE && <RunDemo />}
      </PageHead>
      {failed > 0 && (
        <Notice tone="overdue" icon={TriangleAlert} className="mb-3">
          {plural(failed, "task")} failed after several attempts. Open the log to retry.
        </Notice>
      )}
      <Card className="mb-5">
        <CardHead title="Rules in force" />
        <ul className="grid gap-x-10 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {[
            `Not acknowledged after ${s.ackSlaHours} hours: remind the person. After ${s.ackSlaHours * 2} hours: also tell you.`,
            s.dueReminderDays ? `${plural(s.dueReminderDays, "day")} before a deadline${s.remindOnDueDate ? " and on the day itself" : ""}: remind the person.` : "No reminder before a deadline.",
            s.escalateAfterDays.length ? `Overdue by ${s.escalateAfterDays.join(", ")} days: remind the person and tell you.` : "No overdue escalation.",
            `Review open longer than ${s.reviewSlaHours} hours: remind the reviewer, then tell you.`,
            `A day before a meeting: write the agenda and tell everyone.`,
            s.quietHours ? `No email between ${s.quietHours.start}:00 and ${s.quietHours.end}:00.` : "Emails go out at any hour.",
          ].map((t) => (
            <li key={t} className="flex gap-2.5 text-[13.5px]">
              <Zap className="mt-0.5 size-4 shrink-0 text-[#b08a52]" /> {t}
            </li>
          ))}
        </ul>
      </Card>
      <TabLinks active={tab} tabs={[{ key: "next", label: "Planned", href: "/automation", count: n("pending") }, { key: "log", label: "Done", href: "/automation?tab=log", count: n("done") + n("skipped") + n("failed") + n("cancelled") }, { key: "email", label: "Emails", href: "/automation?tab=email", count: mail.reduce((x, y) => x + y.n, 0) }, { key: "runs", label: "Scheduler", href: "/automation?tab=runs" }]} />
      {(tab === "next" || tab === "log") && (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {(tab === "next" ? rows : log).map(({ j, label }) => (
              <li key={j.id} className="grid items-center gap-x-6 gap-y-1.5 px-5 py-3.5 sm:grid-cols-[1.4fr_1fr_auto]">
                <span>
                  <span className="block font-medium">{JOB[j.type] ?? j.type}</span>
                  {j.workItemId ? (
                    <Link href={`/drawings/${j.workItemId}`} className="text-[13px] text-muted hover:underline">
                      {label}
                    </Link>
                  ) : (
                    <Link href={j.payload.transmittalId ? `/transmittals/${j.payload.transmittalId}` : j.payload.meetingId ? `/meetings/${j.payload.meetingId}` : "/overview"} className="text-[13px] text-muted hover:underline">
                      {j.payload.transmittalId ? "Open transmittal" : j.payload.meetingId ? "Open meeting" : "Whole project"}
                    </Link>
                  )}
                </span>
                <span className="text-[13px] text-muted">
                  {j.status === "pending" ? (j.runAt <= new Date() ? "Due now" : `In ${since(new Date(), j.runAt)}, ${fmtDateTime(j.runAt, a.tz)}`) : `${j.finishedAt ? fmtDateTime(j.finishedAt, a.tz) : ""}${j.result ? `. ${j.result}` : ""}`}
                  {j.lastError && <span className="block text-overdue-ink">Attempt {j.attempts}: {j.lastError}</span>}
                </span>
                <span className="flex items-center gap-2 sm:justify-self-end">
                  <Badge tone={JOB_TONE[j.status]}>{{ pending: "Planned", running: "Running", done: "Done", skipped: "Not needed", failed: "Failed", cancelled: "Cancelled" }[j.status]}</Badge>
                  {j.status === "failed" && <RetryButton kind="job" id={j.id} />}
                </span>
              </li>
            ))}
          </ul>
          {!(tab === "next" ? rows : log).length && <Empty icon={Clock} title={tab === "next" ? "Nothing is planned" : "Nothing has run yet"} />}
        </Card>
      )}
      {tab === "email" && (
        <>
          <Notice icon={Mail} className="mb-3">
            {env.DEMO_MODE && !env.DEMO_EMAIL_TO ? "This is a demonstration workspace. Emails are written and stored here, but never sent to anyone." : channels.email.name === "brevo" ? "Emails are sent through Brevo. Several updates for one person are combined into one message." : "No email provider is connected. Messages are captured here and not sent."} SMS and WhatsApp are not connected.
          </Notice>
          <Card className="p-0">
            <ul className="divide-y divide-line">
              {emails.map(({ d, who }) => (
                <li key={d.id} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <span className="min-w-0 flex-1 basis-64">
                      <span className="block font-medium">{d.subject}</span>
                      <span className="text-[13px] text-muted">
                        To {who}, {d.recipient}, {fmtDateTime(d.createdAt, a.tz)}
                        {d.attempts > 1 ? `, ${d.attempts} attempts` : ""}
                      </span>
                    </span>
                    <Badge tone={MAIL_TONE[d.status]}>{MAIL[d.status]}</Badge>
                    {d.status === "failed" && <RetryButton kind="delivery" id={d.id} />}
                  </div>
                  {d.lastError && <p className="mt-1 text-[13px] text-overdue-ink">{d.lastError}</p>}
                  <details className="mt-1 text-[13px]">
                    <summary className="w-fit text-muted hover:text-ink">Read the message</summary>
                    <p className="mt-2 max-h-72 overflow-y-auto rounded-2xl bg-workspace p-4 break-words whitespace-pre-wrap">{d.body}</p>
                  </details>
                </li>
              ))}
            </ul>
            {!emails.length && <Empty icon={Mail} title="No email yet" />}
          </Card>
        </>
      )}
      {tab === "runs" && (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3.5">
                <CircleCheck className="size-4 text-approved-ink" />
                <span className="flex-1 basis-52 font-medium">{r.trigger === "demo" ? "Started by hand for the demonstration" : "Started by the scheduler"}</span>
                <span className="text-[13px] text-muted">{r.trigger === "demo" ? `${r.stats.done ?? 0} done, ${r.stats.skipped ?? 0} not needed, ${r.stats.failed ?? 0} failed, ${r.stats.emails ?? 0} emails` : "All projects"}</span>
                <span className="text-[13px] text-muted">{fmtDateTime(r.startedAt, a.tz)}</span>
              </li>
            ))}
          </ul>
          {!runs.length && (
            <Empty icon={Clock} title="The scheduler has not called yet">
              An external scheduler calls SiteFlow at regular intervals. See the deployment guide.
            </Empty>
          )}
        </Card>
      )}
    </>
  );
}
const jobRows = (where: SQL | undefined, order: SQL | typeof jobs.runAt) =>
  db
    .select({ j: jobs, label: sql<string>`coalesce(${workItems.drawingNumber}, ${workItems.code})` })
    .from(jobs)
    .leftJoin(workItems, eq(workItems.id, jobs.workItemId))
    .where(where)
    .orderBy(sql`${order}`)
    .limit(100);
