import { CalendarDays } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ScheduleMeeting } from "@/components/meeting/forms";
import { Badge, Card, CardHead, Empty, PageHead } from "@/components/ui";
import { addDays, dueText, fmtDateTime, plural, todayIn, weekdayOf } from "@/lib/time";
import { listMeetings, openActions } from "@/server/meetings";
import { pageActor } from "@/server/page";

export const metadata: Metadata = { title: "Meetings" };
export default async function Meetings() {
  const a = await pageActor();
  const [rows, actions] = await Promise.all([listMeetings(a), openActions(a, 30)]);
  const today = todayIn(a.tz);
  let next = addDays(today, 1);
  while (weekdayOf(next) !== a.settings.meeting.weekday) next = addDays(next, 1);
  const now = new Date();
  const ahead = rows.filter((m) => m.status === "scheduled").reverse();
  const past = rows.filter((m) => m.status !== "scheduled");
  const site = a.role === "contractor";
  return (
    <>
      <PageHead title="Coordination meetings" note={site ? "Meeting times and the actions given to you." : "The agenda is written from live project data a day before each meeting."}>
        {a.role === "pm" && <ScheduleMeeting date={next} time={a.settings.meeting.time} />}
      </PageHead>
      <div className="grid items-start gap-3 lg:grid-cols-[1.4fr_1fr]">
        <div className="grid gap-3">
          {ahead.map((m, i) => (
            <Link key={m.id} href={`/meetings/${m.id}`} className={`block rounded-card p-6 transition-opacity hover:opacity-90 ${i === 0 ? "bg-ink text-white" : "bg-card"}`}>
              <span className={i === 0 ? "text-white/65" : "text-muted"}>
                {m.number}
                {m.scheduledAt < now ? ", waiting for notes" : ""}
              </span>
              <span className="mt-1 block text-[22px] font-semibold">{fmtDateTime(m.scheduledAt, a.tz)}</span>
              <span className="mt-1 block">{m.title}</span>
              <span className={`mt-3 block text-[13px] ${i === 0 ? "text-sand" : "text-muted"}`}>{site ? m.location : m.points ? `${plural(m.points, "point")} on the agenda` : "Agenda not prepared yet"}</span>
            </Link>
          ))}
          {!ahead.length && (
            <Card>
              <Empty icon={CalendarDays} title="No meeting is scheduled" />
            </Card>
          )}
          {past.length > 0 && (
            <Card>
              <CardHead title="Earlier meetings" />
              <ul className="divide-y divide-line">
                {past.map((m) => (
                  <li key={m.id}>
                    <Link href={`/meetings/${m.id}`} className="flex items-center justify-between gap-4 py-3 hover:underline">
                      <span>
                        <span className="block font-medium">{fmtDateTime(m.scheduledAt, a.tz)}</span>
                        <span className="text-[13px] text-muted">
                          {m.number}, {m.title}
                        </span>
                      </span>
                      {m.status === "cancelled" ? <Badge>Cancelled</Badge> : m.open ? <Badge tone="pending">{plural(m.open, "open action")}</Badge> : <Badge tone="approved">{m.actions ? "All actions done" : "No action"}</Badge>}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <Card>
          <CardHead title={a.role === "pm" ? "Open actions" : "Your open actions"} />
          {actions.length ? (
            <ul className="divide-y divide-line">
              {actions.map((x) => (
                <li key={x.id}>
                  <Link href={`/meetings/${x.meetingId}`} className="block py-3 hover:underline">
                    <span className="block">{x.body}</span>
                    <span className={`text-[13px] ${x.dueDate && x.dueDate < today ? "font-medium text-overdue-ink" : "text-muted"}`}>
                      {x.owner ?? "No owner"}, {dueText(x.dueDate, today).toLowerCase()}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-[13px] text-muted">No open action.</p>
          )}
        </Card>
      </div>
    </>
  );
}
