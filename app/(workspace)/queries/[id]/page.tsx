import { FileStack } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { QueryActions, QueryReply } from "@/components/query/actions";
import { Avatar, Badge, Card, CardHead, Notice, PageHead, Person } from "@/components/ui";
import { cn } from "@/lib/cn";
import { PRIORITY_LABEL, RFI_LABEL, RFI_STATUSES, RFI_TONE, revLabel } from "@/lib/domain";
import { dueText, fmtDate, fmtDateTime, since, todayIn } from "@/lib/time";
import { isUuid, orNotFound, pageActor } from "@/server/page";
import { registerFacets } from "@/server/register";
import { getRfi } from "@/server/rfis";

export const metadata: Metadata = { title: "Site query" };
export default async function QueryPage({ params }: { params: Promise<{ id: string }> }) {
  const a = await pageActor();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [r, facets] = await Promise.all([orNotFound(getRfi(a, id)), registerFacets(a)]);
  const today = todayIn(a.tz);
  const at = RFI_STATUSES.indexOf(r.status);
  const done = r.status === "accepted" || r.status === "closed";
  return (
    <>
      <PageHead crumbs={[{ label: "Site queries", href: "/queries" }, { label: r.number }]} title={r.subject} note={`Raised by ${r.raisedBy} ${since(r.createdAt)} ago`}>
        <Badge tone={RFI_TONE[r.status]} className="h-9 px-4 text-sm">
          {RFI_LABEL[r.status]}
        </Badge>
      </PageHead>
      <ol className="no-bar mb-4 flex gap-1 overflow-x-auto" aria-label="Progress">
        {RFI_STATUSES.map((s, i) => (
          <li key={s} aria-current={i === at ? "step" : undefined} className="min-w-28 flex-1">
            <span className={cn("block h-1.5 rounded-full", i < at || r.status === "closed" ? "bg-ink" : i === at ? "bg-sand" : "bg-[#e4e2dc]")} />
            <span className={cn("mt-1.5 block text-xs whitespace-nowrap", i === at ? "font-semibold" : "text-muted")}>{RFI_LABEL[s]}</span>
          </li>
        ))}
      </ol>
      <div className="grid items-start gap-3 lg:grid-cols-[1.65fr_1fr]">
        <div className="grid gap-3">
          <Card>
            <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{r.description}</p>
            {r.photos.length > 0 && (
              <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {r.photos.map((p) => (
                  <li key={p.id}>
                    <a href={`/api/files/${p.id}`} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element -- private file behind a signed redirect */}
                      <img src={`/api/files/${p.id}`} alt={`Site photograph ${p.name}`} loading="lazy" className="aspect-[4/3] w-full rounded-2xl bg-fill object-cover" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {r.response && (
            <Card className="bg-ink text-white">
              <p className="text-[13px] text-white/65">
                Response from {r.assignee}, {fmtDateTime(r.respondedAt, a.tz)}
              </p>
              <p className="mt-1.5 text-[15px] leading-relaxed whitespace-pre-wrap">{r.response}</p>
              {done && r.resolution && r.resolution !== r.response && <p className="mt-3 border-t border-white/15 pt-3">{r.resolution}</p>}
            </Card>
          )}
          {r.actions.length > 0 && (
            <Card className="bg-sand-soft">
              <QueryActions id={r.id} version={r.version} actions={r.actions} today={today} people={facets.people.filter((p) => p.role !== "contractor")} />
            </Card>
          )}
          <Card>
            <CardHead title="Conversation" />
            <ul className="grid gap-4">
              {r.thread.map((c) => (
                <li key={c.id} className="flex gap-3">
                  <Avatar name={c.author} size={30} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] text-muted">
                      <span className="font-medium text-text">{c.author}</span>, {fmtDateTime(c.createdAt, a.tz)}
                    </p>
                    <p className="whitespace-pre-wrap">{c.body}</p>
                  </div>
                </li>
              ))}
              {!r.thread.length && <li className="text-[13px] text-muted">No message yet.</li>}
            </ul>
            {r.status !== "closed" && <QueryReply id={r.id} />}
          </Card>
        </div>
        <div className="grid gap-3">
          {r.request && (
            <Notice tone={r.request.status === "pending" ? "pending" : r.request.status === "authorised" ? "approved" : "neutral"} icon={FileStack}>
              {r.request.status === "pending" ? "A new drawing revision has been requested and waits for a decision." : r.request.status === "authorised" ? "A new drawing revision was authorised." : `The request for a new revision was declined. ${r.request.decisionNote}`}
              {r.item && (
                <Link href={`/drawings/${r.item.id}`} className="mt-1 block font-semibold underline">
                  {r.request.status === "pending" && (a.role === "pm" || a.role === "architect") ? "Decide on the drawing page" : "Open the drawing"}
                </Link>
              )}
            </Notice>
          )}
          <Card>
            <CardHead title="Details" />
            <dl className="grid gap-3.5">
              <div>
                <dt className="mb-1 text-[13px] text-muted">To answer</dt>
                <dd>
                  <Person name={r.assignee} size={30} sub={done ? undefined : dueText(r.dueDate, today)} />
                </dd>
              </div>
              {r.item && (
                <div>
                  <dt className="mb-1 text-[13px] text-muted">Drawing</dt>
                  <dd>
                    <Link href={`/drawings/${r.item.id}`} className="font-medium hover:underline">
                      {r.item.label} {r.item.revision === null ? "" : revLabel(r.item.revision)}
                    </Link>
                    <span className="block text-[13px] text-muted">{r.item.title}</span>
                  </dd>
                </div>
              )}
              {[
                ["Place", [r.location, r.floor].filter(Boolean).join(", ")],
                ["Priority", PRIORITY_LABEL[r.priority]],
                ["Due", fmtDate(r.dueDate)],
                ["Closed", r.closedAt ? fmtDateTime(r.closedAt, a.tz) : ""],
              ]
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4">
                    <dt className="text-[13px] text-muted">{k}</dt>
                    <dd className="text-right">{v}</dd>
                  </div>
                ))}
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
