import { CircleCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FollowUpButton } from "@/components/drawing/actions";
import { Badge, Card, Empty, LinkButton, PageHead, Person, StatusBadge, TabLinks } from "@/components/ui";
import { cn } from "@/lib/cn";
import { DISCIPLINE_LABEL, revLabel } from "@/lib/domain";
import { dueText, plural, since, todayIn } from "@/lib/time";
import { flat, pageActor, type Search } from "@/server/page";
import { listRegister, registerQuery } from "@/server/register";

export const metadata: Metadata = { title: "Reviews" };
const TABS = {
  mine: { label: "With me", q: { owner: "me", flag: "review" }, empty: "No drawing is waiting for your review." },
  all: { label: "All open reviews", q: { flag: "review" }, empty: "No drawing is being reviewed." },
  corrections: { label: "Corrections", q: { status: "changes_requested" }, empty: "No correction is open." },
  approvals: { label: "Extra approvals", q: { status: "approved,final_locked" }, empty: "No extra approval or sign-off is due." },
  issue: { label: "Ready to issue", q: { status: "awaiting_issue" }, empty: "No approved drawing is waiting to be issued." },
} as const;
type Tab = keyof typeof TABS;

export default async function Reviews({ searchParams }: { searchParams: Search }) {
  const a = await pageActor("pm", "architect", "structural", "mep");
  const asked = (await flat(searchParams)).tab as Tab;
  const reviewer = a.role === "architect";
  const keys: Tab[] = reviewer ? ["mine", "corrections", "approvals", "issue"] : a.role === "pm" ? ["all", "corrections", "approvals", "issue"] : ["all", "corrections", "approvals"];
  const own = a.role === "structural" ? { discipline: "STR" } : a.role === "mep" ? { discipline: "MEP" } : {};
  const lists = await Promise.all(keys.map((k) => listRegister(a, registerQuery.parse({ ...TABS[k].q, ...own, sort: "waiting", size: 60 }))));
  const tab = keys.includes(asked) ? asked : keys[0]!;
  const { rows } = lists[keys.indexOf(tab)]!;
  const today = todayIn(a.tz);
  const sla = a.settings.reviewSlaHours * 3_600_000;
  const now = new Date().getTime();
  return (
    <>
      <PageHead title={reviewer ? "Your review queue" : "Reviews"} note={`Longest waiting first. The agreed review time is ${a.settings.reviewSlaHours} hours.`}>
        {tab === "issue" && rows.length > 0 && <LinkButton href="/transmittals?new=1">Issue drawings</LinkButton>}
      </PageHead>
      <TabLinks active={tab} tabs={keys.map((k, i) => ({ key: k, label: TABS[k].label, href: `/reviews?tab=${k}`, count: lists[i]!.total }))} />
      {rows.length ? (
        <ul className="stagger grid gap-2.5">
          {rows.map((r) => {
            const late = !!r.submittedAt && now - r.submittedAt.getTime() > sla;
            return (
              <li key={r.id}>
                <Card className="grid items-center gap-x-6 gap-y-3 p-4 sm:px-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto_auto]">
                  <Link href={`/drawings/${r.id}${["review", "mine", "all"].includes(tab) ? "/review" : ""}`} className="min-w-0 hover:underline">
                    <span className="block truncate font-semibold">{r.title}</span>
                    <span className="block truncate text-[13px] text-muted">
                      {r.label} {r.latestRevision === null ? "" : revLabel(r.latestRevision)}, {DISCIPLINE_LABEL[r.discipline]}, prepared by {r.assignee}
                    </span>
                  </Link>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={r.status} />
                    {late && <Badge tone="overdue">Past agreed time</Badge>}
                  </span>
                  <span className="flex items-center justify-between gap-6 text-[13px] lg:w-72">
                    <Person name={r.owner} size={26} sub={r.submittedAt ? `${since(r.submittedAt)} in review` : `for ${since(r.ownerSince)}`} />
                    <span className={cn("text-right", r.overdue ? "font-medium text-overdue-ink" : "text-muted")}>{r.approvedAt ? "" : dueText(r.dueDate, today)}</span>
                  </span>
                  {["mine"].includes(tab) ? (
                    <LinkButton href={`/drawings/${r.id}/review`}>Review</LinkButton>
                  ) : a.role === "pm" && tab !== "issue" && r.ownerId !== a.userId ? (
                    <FollowUpButton id={r.id} owner={r.owner} />
                  ) : (
                    <LinkButton href={`/drawings/${r.id}`} variant="secondary" size="sm">
                      Open
                    </LinkButton>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      ) : (
        <Card>
          <Empty icon={CircleCheck} title={TABS[tab].empty} />
        </Card>
      )}
      {lists[keys.indexOf(tab)]!.total > rows.length && <p className="mt-4 text-[13px] text-muted">{plural(lists[keys.indexOf(tab)]!.total - rows.length, "more item")} in the register.</p>}
    </>
  );
}
