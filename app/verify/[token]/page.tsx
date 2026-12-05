import { eq, sql } from "drizzle-orm";
import { CircleCheck, CircleX, Octagon, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { Logo } from "@/components/logo";
import { REVISION_STATUS_LABEL, revLabel } from "@/lib/domain";
import { fmtDate } from "@/lib/time";
import { db, organisations, revisions, transmittalItems, transmittals, workItems } from "@/server/db";
import { clientIp, rateLimit } from "@/server/rate-limit";

export const metadata: Metadata = { title: "Check a drawing", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * What a QR code opens, for anyone who scans a print. It answers one question: may this copy still be used?
 * It shows the drawing number, revision and status. No title, project, people, file or link to the drawing.
 */
export default async function Verify({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let limited = false;
  await rateLimit("verify", clientIp(await headers()), 60, 60).catch(() => (limited = true));
  const valid = /^[0-9a-f]{32}$/.test(token) && !limited;
  const [rev] = valid
    ? await db
        .select({ number: revisions.number, status: revisions.status, approvedAt: revisions.approvedAt, dn: workItems.drawingNumber, code: workItems.code, hold: workItems.executionHold, demo: organisations.isDemo })
        .from(revisions)
        .innerJoin(workItems, eq(workItems.id, revisions.workItemId))
        .innerJoin(organisations, eq(organisations.id, revisions.orgId))
        .where(eq(revisions.verifyToken, token))
    : [];
  const [tr] =
    valid && !rev
      ? await db
          .select({ number: transmittals.number, issuedAt: transmittals.issuedAt, demo: organisations.isDemo, total: sql<number>`(select count(*)::int from ${transmittalItems} where transmittal_id = ${transmittals.id})`, current: sql<number>`(select count(*)::int from transmittal_items ti join drawing_revisions r on r.id = ti.revision_id where ti.transmittal_id = ${transmittals.id} and r.status = 'current')` })
          .from(transmittals)
          .innerJoin(organisations, eq(organisations.id, transmittals.orgId))
          .where(eq(transmittals.verifyToken, token))
      : [];
  const demo = rev?.demo ?? tr?.demo;
  const view = rev
    ? rev.status === "superseded"
      ? { tone: "bg-overdue text-overdue-ink", icon: TriangleAlert, title: "Do not use this copy", text: "A newer revision has replaced it. Withdraw this print from site." }
      : rev.hold
        ? { tone: "bg-overdue text-overdue-ink", icon: Octagon, title: "Stop. On hold", text: "Building from this drawing has been stopped while a change is prepared." }
        : rev.status === "current"
          ? { tone: "bg-approved text-approved-ink", icon: CircleCheck, title: "Current revision", text: "This is the revision in force on site." }
          : { tone: "bg-pending text-pending-ink", icon: TriangleAlert, title: "Not issued to site yet", text: `Status: ${REVISION_STATUS_LABEL[rev.status].toLowerCase()}.` }
    : tr
      ? { tone: tr.current === tr.total ? "bg-approved text-approved-ink" : "bg-pending text-pending-ink", icon: tr.current === tr.total ? CircleCheck : TriangleAlert, title: "Genuine transmittal", text: tr.current === tr.total ? "All drawings in it are still current." : `${tr.current} of its ${tr.total} drawings are still current. Check each print before use.` }
      : { tone: "bg-overdue text-overdue-ink", icon: CircleX, title: limited ? "Too many checks" : "Not recognised", text: limited ? "Wait a minute and scan again." : "This code does not belong to a drawing or transmittal in SiteFlow." };
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center p-4">
      <div className="w-full max-w-md overflow-hidden rounded-panel bg-card">
        <div className="px-7 pt-7">
          <Logo />
        </div>
        <div className={`m-4 rounded-card p-6 ${view.tone}`}>
          <view.icon className="size-9" />
          <h1 className="mt-4 text-2xl font-semibold">{view.title}</h1>
          <p className="mt-1.5 text-[15px]">{view.text}</p>
        </div>
        {(rev || tr) && (
          <dl className="grid gap-3 px-7 pt-2 pb-7 text-[15px]">
            {(rev ? [["Drawing", rev.dn ?? rev.code], ["Revision", revLabel(rev.number)], ["Approved", fmtDate(rev.approvedAt)]] : [["Transmittal", tr!.number], ["Issued", fmtDate(tr!.issuedAt)]]).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-6">
                <dt className="text-muted">{k}</dt>
                <dd className="text-right font-semibold break-all">{v}</dd>
              </div>
            ))}
            {demo && <p className="rounded-xl bg-fill px-4 py-3 text-[13px]">Demonstration data. Not for construction.</p>}
          </dl>
        )}
      </div>
    </main>
  );
}
