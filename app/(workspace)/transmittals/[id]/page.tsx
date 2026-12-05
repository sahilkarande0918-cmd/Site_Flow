import { Check, Download, Octagon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AckButton } from "@/components/site/controls";
import { Badge, buttonClass, Card, CardHead, Notice, PageHead, Person } from "@/components/ui";
import { REVISION_STATUS_LABEL, REVISION_TONE, revLabel } from "@/lib/domain";
import { fmtDateTime } from "@/lib/time";
import { isUuid, orNotFound, pageActor } from "@/server/page";
import { getTransmittal } from "@/server/transmittals";

export const metadata: Metadata = { title: "Transmittal" };
export default async function TransmittalPage({ params }: { params: Promise<{ id: string }> }) {
  const a = await pageActor();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const t = await orNotFound(getTransmittal(a, id));
  const mine = t.recipients.find((r) => r.userId === a.userId);
  const site = a.role === "contractor";
  return (
    <>
      <PageHead crumbs={[{ label: "Transmittals", href: "/transmittals" }, { label: t.number }]} title={t.number} note={`${t.purpose}. Issued ${fmtDateTime(t.issuedAt, a.tz)} by ${t.issuedBy}.`}>
        <a href={`/api/transmittals/${t.id}`} className={buttonClass({ variant: "secondary" })}>
          <Download /> PDF
        </a>
      </PageHead>
      {mine && !mine.acknowledgedAt && (
        <Notice tone="pending" className="mb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-medium">Please confirm that you received these drawings.</span>
            <AckButton url={`/api/transmittals/${t.id}`} size="lg" />
          </div>
        </Notice>
      )}
      <div className="grid items-start gap-3 lg:grid-cols-[1.8fr_1fr]">
        <Card>
          <CardHead title="Drawings" note="Exactly these revisions were issued. The record cannot be changed" />
          <ul className="divide-y divide-line">
            {t.items.map((i) => (
              <li key={i.revisionId} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 first:pt-0 last:pb-0">
                <span className="tabular flex size-11 shrink-0 items-center justify-center rounded-xl bg-fill font-semibold">{revLabel(i.number)}</span>
                <Link href={site ? `/drawings/${i.workItemId}/view?rev=${i.number}` : `/drawings/${i.workItemId}`} className="min-w-0 flex-1 basis-52 hover:underline">
                  <span className="block font-medium">{i.title}</span>
                  <span className="block text-[13px] text-muted">{i.drawingNumber ?? i.code}</span>
                </Link>
                {i.executionHold && i.status === "current" ? (
                  <Badge tone="overdue">
                    <Octagon className="size-3" /> Do not build
                  </Badge>
                ) : (
                  <Badge tone={REVISION_TONE[i.status]}>{REVISION_STATUS_LABEL[i.status]}</Badge>
                )}
              </li>
            ))}
          </ul>
        </Card>
        <div className="grid gap-3">
          <Card>
            <CardHead title="Receipt" />
            <ul className="grid gap-3">
              {t.recipients.map((r) => (
                <li key={r.userId} className="flex items-center justify-between gap-3">
                  <Person name={r.name} sub={r.acknowledgedAt ? fmtDateTime(r.acknowledgedAt, a.tz) : "Not confirmed yet"} />
                  {r.acknowledgedAt && <Check className="size-5 text-approved-ink" aria-label="Received" />}
                </li>
              ))}
            </ul>
          </Card>
          {t.notes && (
            <Card>
              <CardHead title="Notes" />
              <p className="whitespace-pre-wrap">{t.notes}</p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
