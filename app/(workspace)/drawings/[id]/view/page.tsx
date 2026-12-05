import { Octagon, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PdfView } from "@/components/drawing/pdf-view";
import { AckButton } from "@/components/site/controls";
import { Badge, LinkButton, Notice, PageHead } from "@/components/ui";
import { ALLOWED_EXT, REVISION_STATUS_LABEL, REVISION_TONE, revLabel } from "@/lib/domain";
import { fmtDate } from "@/lib/time";
import { getItemDetail } from "@/server/item-detail";
import { flat, isUuid, orNotFound, pageActor, type Search } from "@/server/page";

export const metadata: Metadata = { title: "Drawing" };
/** Reading view for people who may open a revision but do not take part in its review. */
export default async function ViewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const a = await pageActor();
  const { id } = await params;
  const { rev } = await flat(searchParams);
  if (!isUuid(id)) notFound();
  const d = await orNotFound(getItemDetail(a, id));
  const r = rev ? d.revisions.find((x) => x.number === Number(rev)) : (d.revisions.find((x) => x.status === "current") ?? d.revisions[0]);
  if (!r?.file) notFound();
  const preview = ALLOWED_EXT[r.file.ext]?.preview ?? false;
  return (
    <>
      <PageHead crumbs={[{ label: "Drawings", href: "/drawings" }, { label: d.label, href: `/drawings/${d.id}` }, { label: revLabel(r.number) }]} title={<span className="text-[22px] sm:text-[26px]">{d.title}</span>}>
        <LinkButton href={`/queries?new=1&item=${d.id}`} variant="secondary">
          Raise a query
        </LinkButton>
      </PageHead>
      <div className="mb-3 grid gap-2">
        {r.status === "superseded" && (
          <Notice tone="overdue" icon={TriangleAlert}>
            <strong>{revLabel(r.number)} is superseded. Do not build from it.</strong> It was replaced on {fmtDate(r.supersededAt, a.tz)}. <a href={`/drawings/${d.id}/view`} className="font-semibold underline">Open the current revision</a>
          </Notice>
        )}
        {d.executionHold && r.status === "current" && (
          <Notice tone="overdue" icon={Octagon}>
            <strong>Stop. Do not build from this drawing</strong> until a new revision is issued or the stop is lifted.
          </Notice>
        )}
        {d.myAckPending && d.myAckPending.revision === r.number && (
          <Notice tone="pending">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>Confirm that you received this drawing.</span>
              <AckButton url={`/api/transmittals/${d.myAckPending.id}`} size="sm" />
            </div>
          </Notice>
        )}
      </div>
      {preview ? (
        <PdfView url={`/api/revisions/${r.id}/file`} kind={r.lockedAt || r.file.ext === "pdf" ? "pdf" : "image"} download={`/api/revisions/${r.id}/file?download=1`} className="h-[72dvh]" toolbar={<Badge tone={REVISION_TONE[r.status]} className="ml-1">{revLabel(r.number)}, {REVISION_STATUS_LABEL[r.status].toLowerCase()}</Badge>} />
      ) : (
        <Notice>
          {ALLOWED_EXT[r.file.ext]?.label} files cannot be shown in the browser. <a className="font-semibold underline" href={`/api/revisions/${r.id}/file?download=1`}>Download the file</a> and open it in your own software, or ask for a PDF.
        </Notice>
      )}
    </>
  );
}
