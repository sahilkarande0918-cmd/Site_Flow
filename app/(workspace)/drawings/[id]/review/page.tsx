import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ReviewWorkspace } from "@/components/drawing/review";
import { LinkButton, PageHead, StatusBadge } from "@/components/ui";
import { ALLOWED_EXT, CHECKLIST, revLabel } from "@/lib/domain";
import { todayIn } from "@/lib/time";
import { getItemDetail, revisionComments } from "@/server/item-detail";
import { flat, isUuid, orNotFound, pageActor, type Search } from "@/server/page";
import { registerFacets } from "@/server/register";

export const metadata: Metadata = { title: "Review" };
export default async function ReviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const a = await pageActor("pm", "architect", "structural", "mep");
  const { id } = await params;
  const { rev } = await flat(searchParams);
  if (!isUuid(id)) notFound();
  const d = await orNotFound(getItemDetail(a, id));
  if (!d.internal) redirect(`/drawings/${id}/view${rev ? `?rev=${rev}` : ""}`);
  const withFile = d.revisions.filter((r) => r.file);
  const r = rev ? withFile.find((x) => x.number === Number(rev)) : withFile[0];
  if (!r?.file) notFound();
  const [comments, facets] = await Promise.all([revisionComments(a, id, r.id), registerFacets(a)]);
  const isLatest = r.number === d.revisions[0]?.number;
  return (
    <>
      <PageHead crumbs={[{ label: "Reviews", href: "/reviews" }, { label: d.label, href: `/drawings/${d.id}` }, { label: revLabel(r.number) }]} title={<span className="text-[22px] sm:text-[26px]">{d.title}</span>}>
        <StatusBadge status={d.status} />
        {withFile.length > 1 && (
          <LinkButton href={`/drawings/${d.id}/compare`} size="sm" variant="secondary">
            Compare revisions
          </LinkButton>
        )}
      </PageHead>
      <ReviewWorkspace
        key={r.id}
        item={{ id: d.id, version: d.version, status: d.status, label: d.label, owner: d.owner, reviewer: d.reviewer, assignee: d.assignee, dueDate: d.dueDate, assigned: !!d.assigneeId }}
        revision={{ id: r.id, number: r.number, status: r.status, locked: !!r.lockedAt, notes: r.notes, uploader: r.uploader, uploadedAt: r.uploadedAt, submittedAt: r.submittedAt, approver: r.approver, approvedAt: r.approvedAt, checklist: r.checklist, ext: r.file.ext, preview: ALLOWED_EXT[r.file.ext]?.preview ?? false }}
        revisions={withFile.map((x) => ({ number: x.number, status: x.status, at: x.uploadedAt }))}
        comments={comments}
        actions={isLatest ? d.actions.filter((x) => !["hold", "cancel"].includes(x.action)) : []}
        people={facets.people}
        me={{ id: a.userId, canResolve: a.role === "architect" || d.reviewerId === a.userId }}
        checklist={CHECKLIST}
        today={todayIn(a.tz)}
        tz={a.tz}
      />
    </>
  );
}
