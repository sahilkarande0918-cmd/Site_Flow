import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionTick, AddEntry, AgendaEditor, MeetingStatus, NotesEditor, SuggestActions } from "@/components/meeting/forms";
import { Badge, buttonClass, Card, CardHead, PageHead } from "@/components/ui";
import { cn } from "@/lib/cn";
import { dueText, fmtDateTime, todayIn } from "@/lib/time";
import { aiStatus } from "@/server/ai/provider";
import { getMeeting } from "@/server/meetings";
import { isUuid, orNotFound, pageActor } from "@/server/page";
import { registerFacets } from "@/server/register";

export const metadata: Metadata = { title: "Meeting" };
export default async function MeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const a = await pageActor();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [m, facets] = await Promise.all([orNotFound(getMeeting(a, id)), registerFacets(a)]);
  const pm = a.role === "pm";
  const site = a.role === "contractor";
  const today = todayIn(a.tz);
  const people = facets.people.map((p) => ({ id: p.id, name: p.name }));
  const decisions = m.entries.filter((e) => e.kind === "decision");
  const actions = m.entries.filter((e) => e.kind === "action");
  return (
    <>
      <PageHead crumbs={[{ label: "Meetings", href: "/meetings" }, { label: m.number }]} title={m.title} note={`${fmtDateTime(m.scheduledAt, a.tz)}${m.location ? `, ${m.location}` : ""}`}>
        {m.status !== "scheduled" && <Badge tone={m.status === "completed" ? "approved" : "neutral"} className="h-10 px-4">{m.status === "completed" ? "Held" : "Cancelled"}</Badge>}
        {!site && (
          <a href={`/api/meetings/${m.id}`} className={buttonClass({ variant: "secondary" })}>
            <Download /> {m.status === "completed" ? "Minutes PDF" : "Agenda PDF"}
          </a>
        )}
        {pm && <MeetingStatus id={m.id} status={m.status} />}
      </PageHead>
      <div className={cn("grid items-start gap-3", !site && "lg:grid-cols-[1.35fr_1fr]")}>
        {!site && (
          <Card>
            <CardHead title="Agenda" note={m.agendaAt ? `${m.agendaEdited ? "Edited by the Project Manager. First prepared" : "Prepared from project data"} ${fmtDateTime(m.agendaAt, a.tz)}` : "Not prepared yet. It is written automatically a day before"} action={pm && m.status !== "cancelled" && <AgendaEditor id={m.id} agenda={m.agenda} edited={m.agendaEdited} />} />
            <div className="grid gap-6">
              {m.agenda.map((s) => (
                <section key={s.key + s.title}>
                  <h3 className="mb-2 flex items-center gap-2 text-[14px] font-semibold">
                    {s.title} <span className="tabular font-normal text-muted">{s.items.length}</span>
                  </h3>
                  <ul className="grid gap-1">
                    {s.items.map((i, n) => (
                      <li key={n} className="rounded-xl bg-workspace px-3.5 py-2.5">
                        {i.link ? (
                          <Link href={i.link} className="hover:underline">
                            {i.text}
                          </Link>
                        ) : (
                          i.text
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {!m.agenda.length && <p className="py-8 text-center text-[13px] text-muted">{pm ? "Choose Prepare now to write it from the present state of the project." : "The agenda will appear here."}</p>}
            </div>
          </Card>
        )}
        <div className="grid gap-3">
          {!site && (
            <Card>
              <CardHead title="Notes" />
              {pm ? <NotesEditor id={m.id} notes={m.notes} /> : <p className="whitespace-pre-wrap">{m.notes || <span className="text-muted">No notes yet.</span>}</p>}
              {pm && m.notes.length > 10 && <SuggestActions id={m.id} notes={m.notes} people={people} ai={aiStatus().ready} />}
            </Card>
          )}
          {!site && (
            <Card>
              <CardHead title="Decisions" action={pm && <AddEntry id={m.id} kind="decision" people={people} today={today} />} />
              {decisions.length ? (
                <ul className="grid gap-2">
                  {decisions.map((d) => (
                    <li key={d.id} className="border-l-[3px] border-sand pl-3">
                      {d.body} <Ref e={d} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-muted">No decision recorded.</p>
              )}
            </Card>
          )}
          <Card>
            <CardHead title={site ? "Your actions" : "Actions"} action={pm && <AddEntry id={m.id} kind="action" people={people} today={today} />} />
            {actions.length ? (
              <ul className="divide-y divide-line">
                {actions.map((x) => (
                  <li key={x.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                    <ActionTick id={x.id} done={!!x.doneAt} disabled={!pm && x.ownerId !== a.userId} label={x.body} />
                    <span className="min-w-0">
                      <span className={cn(x.doneAt && "text-muted line-through")}>{x.body}</span> <Ref e={x} />
                      <span className={cn("block text-[13px]", !x.doneAt && x.dueDate && x.dueDate < today ? "font-medium text-overdue-ink" : "text-muted")}>
                        {x.owner ?? "No owner"}
                        {!x.doneAt && x.dueDate && `, ${dueText(x.dueDate, today).toLowerCase()}`}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted">No action recorded.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
function Ref({ e }: { e: { workItemId: string | null; drawing: string | null; rfiId: string | null; rfi: string | null } }) {
  return (
    <>
      {e.workItemId && e.drawing && (
        <Link href={`/drawings/${e.workItemId}`} className="text-[13px] text-muted underline hover:text-ink">
          {e.drawing}
        </Link>
      )}{" "}
      {e.rfiId && e.rfi && (
        <Link href={`/queries/${e.rfiId}`} className="text-[13px] text-muted underline hover:text-ink">
          {e.rfi}
        </Link>
      )}
    </>
  );
}
