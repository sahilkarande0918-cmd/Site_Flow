import { Send } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AckButton } from "@/components/site/controls";
import { IssueDialog } from "@/components/transmittal/issue-dialog";
import { Badge, Card, Empty, PageHead, Pager } from "@/components/ui";
import { fmtDateTime, plural } from "@/lib/time";
import { pickItems } from "@/server/dashboard";
import { flat, pageActor, type Search } from "@/server/page";
import { registerFacets } from "@/server/register";
import { listTransmittals } from "@/server/transmittals";

export const metadata: Metadata = { title: "Transmittals" };
export default async function Transmittals({ searchParams }: { searchParams: Search }) {
  const a = await pageActor();
  const q = await flat(searchParams);
  const page = Math.max(1, Number(q.page) || 1);
  const lead = a.role === "pm" || a.role === "architect";
  const [{ rows, total }, ready, facets] = await Promise.all([listTransmittals(a, page), lead ? pickItems(a, { status: "awaiting_issue", sort: "waiting" }, 60) : [], registerFacets(a)]);
  const site = a.role === "contractor";
  return (
    <>
      <PageHead title={site ? "Issued to you" : "Transmittals"} note={site ? "Each entry is a set of approved drawings sent to you. Acknowledge what you received." : "A permanent record of which revision went to whom, and when it was received."}>
        {lead && <IssueDialog ready={ready.map((r) => ({ id: r.id, label: r.label, title: r.title }))} contractors={facets.people.filter((p) => p.role === "contractor")} initial={!!q.new} preset={q.item} />}
      </PageHead>
      {rows.length ? (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {rows.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
                <Link href={`/transmittals/${t.id}`} className="min-w-0 flex-1 basis-56 hover:underline">
                  <span className="block font-semibold">
                    {t.number} <span className="font-normal text-muted">{plural(t.drawings, "drawing")}</span>
                  </span>
                  <span className="text-[13px] text-muted">
                    {t.purpose}, {fmtDateTime(t.issuedAt, a.tz)}, by {t.issuedBy}
                  </span>
                </Link>
                {t.myAckPending ? (
                  <AckButton url={`/api/transmittals/${t.id}`} />
                ) : (
                  <Badge tone={t.acknowledged === t.recipients ? "approved" : "pending"}>{t.acknowledged === t.recipients ? "Received" : `${t.recipients - t.acknowledged} not confirmed`}</Badge>
                )}
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Card>
          <Empty icon={Send} title="Nothing has been issued yet">{lead ? "Approved drawings appear under Issue drawings." : "You will be notified when drawings are issued."}</Empty>
        </Card>
      )}
      <Pager page={page} size={25} total={total} href={(p) => `/transmittals?page=${p}`} />
    </>
  );
}
