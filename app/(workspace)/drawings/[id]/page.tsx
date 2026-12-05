import { Ban, Check, CircleAlert, Download, Eye, GitCompareArrows, Lock, MessageCircleQuestion, Octagon, Paperclip } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionBar, AttachmentButton, DecideRequest, DependencyEditor, EditItem, FollowUpButton, HoldToggle, RequestRevision, ShareDialog, UploadRevision } from "@/components/drawing/actions";
import { Stepper } from "@/components/drawing/stepper";
import { AckButton, ProgressControl } from "@/components/site/controls";
import { Avatar, Badge, buttonClass, Card, CardHead, LinkButton, Notice, PageHead, Person, StatusBadge } from "@/components/ui";
import { cn } from "@/lib/cn";
import { ALLOWED_EXT, CHECKLIST, DISCIPLINE_LABEL, PRIORITY_LABEL, REVISION_STATUS_LABEL, REVISION_TONE, RFI_LABEL, RFI_TONE, revLabel, SERVICES, STATUS_LABEL, TEMPLATES } from "@/lib/domain";
import { actionWords, stageChange } from "@/lib/history";
import { dueText, fmtBytes, fmtDate, fmtDateTime, fmtDuration, since, todayIn } from "@/lib/time";
import { env } from "@/server/env";
import { getItemDetail } from "@/server/item-detail";
import { isUuid, orNotFound, pageActor } from "@/server/page";
import { registerFacets } from "@/server/register";

type Props = { params: Promise<{ id: string }> };
export const metadata: Metadata = { title: "Drawing" };

export default async function DrawingPage({ params }: Props) {
  const a = await pageActor();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [d, facets] = await Promise.all([orNotFound(getItemDetail(a, id)), registerFacets(a)]);
  const today = todayIn(a.tz);
  const site = a.role === "contractor";
  const lead = a.role === "pm" || a.role === "architect";
  const current = d.revisions.find((r) => r.status === "current");
  const top = d.revisions[0];
  const pendingRequest = d.requests.find((r) => r.status === "pending");
  const released = !!d.releasedRevisionId;
  const closedForWork = ["final_locked", "awaiting_issue", "issued", "execution", "completed"].includes(d.status);
  const waitsFor = d.upstream.filter((u) => !u.satisfied);
  const holds = d.released ? [] : d.downstream.filter((x) => !["completed", "cancelled"].includes(x.status));
  const holdsUp = !closedForWork && holds.length > 0;
  const chase = a.role === "pm" && !!d.ownerId && d.ownerId !== a.userId && !["completed", "cancelled", "draft"].includes(d.status);
  return (
    <>
      <PageHead
        crumbs={[{ label: "Drawings", href: "/drawings" }, { label: d.label }]}
        title={d.title}
        note={[d.label, d.service ? SERVICES[d.service as keyof typeof SERVICES] : DISCIPLINE_LABEL[d.discipline], [d.tower, d.floor].filter(Boolean).join(" ")].filter(Boolean).join(", ")}
      >
        {top?.file && d.internal && (
          <LinkButton href={`/drawings/${d.id}/review`} variant="secondary">
            <Eye /> Open drawing
          </LinkButton>
        )}
        {site && current && (
          <LinkButton href={`/drawings/${d.id}/view`}>
            <Eye /> Open current drawing
          </LinkButton>
        )}
        {a.role === "pm" && <EditItem item={{ id: d.id, version: d.version, title: d.title, tower: d.tower, floor: d.floor, drawingType: d.drawingType, priority: d.priority, workPackageId: d.workPackageId, reviewerId: d.reviewerId, approved: !!d.approvedAt, hasDrawing: TEMPLATES[d.template].hasDrawing, discipline: d.discipline }} facets={facets} />}
      </PageHead>

      <div className="mb-3 grid gap-2.5 empty:hidden">
        {d.executionHold && released && (
          <Notice tone="overdue" icon={Octagon}>
            <strong>Stop. Do not build from {current ? revLabel(current.number) : "this drawing"}.</strong> {site ? "A corrected revision is being prepared. You will be notified when it is issued." : "The contractor has been told to stop until the hold is lifted or a new revision is issued."}
          </Notice>
        )}
        {site && d.changeInProgress && !d.executionHold && (
          <Notice tone="pending" icon={CircleAlert}>
            A new revision is being prepared. {current ? revLabel(current.number) : "The current revision"} stays valid until the new one is issued.
          </Notice>
        )}
        {d.myAckPending && (
          <Notice tone="pending" icon={Check}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                {d.myAckPending.number} was issued to you {since(d.myAckPending.issuedAt)} ago. Confirm that you received {revLabel(d.myAckPending.revision)}.
              </span>
              <AckButton url={`/api/transmittals/${d.myAckPending.id}`} size="sm" />
            </div>
          </Notice>
        )}
        {d.myReferencePending && (
          <Notice tone="pending" icon={Check}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                This drawing was shared with you as a reference {since(d.myReferencePending.sentAt)} ago. {d.myReferencePending.note}
              </span>
              <AckButton url={`/api/handoffs/${d.myReferencePending.id}`} size="sm" />
            </div>
          </Notice>
        )}
        {pendingRequest && d.internal && (
          <Notice tone="pending" icon={CircleAlert}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="min-w-0 flex-1 basis-72">
                <strong>{pendingRequest.by} asks for a new revision.</strong> {pendingRequest.reason}
              </span>
              {lead ? <DecideRequest id={pendingRequest.id} today={today} people={facets.people.filter((p) => ["architect", "structural", "mep"].includes(p.role))} assigneeId={d.assigneeId} released={released} /> : <span>Waiting for the Project Manager or Architect.</span>}
            </div>
          </Notice>
        )}
      </div>

      {/* Who has it, since when, what it holds up, what happens next */}
      <section className="mb-3 overflow-hidden rounded-card bg-card">
        <div className="grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-4">
          <Fact label={d.status === "completed" ? "Status" : "With"}>{d.owner ? <Person name={d.owner} size={34} sub={site ? undefined : `for ${since(d.ownerSince)}`} /> : <StatusBadge status={d.status} />}</Fact>
          <Fact label="Next action">
            <span className="text-[15px] font-semibold">{d.next}</span>
          </Fact>
          <Fact label={site ? "Current revision" : "Deadline"}>
            {site ? (
              <span className="text-[15px] font-semibold">{current ? revLabel(current.number) : "None"}</span>
            ) : d.dueDate ? (
              <>
                <span className={cn("block text-[15px] font-semibold", d.overdue && "text-overdue-ink")}>{d.approvedAt ? fmtDate(d.dueDate) : dueText(d.dueDate, today)}</span>
                <span className="text-xs text-muted">{d.approvedAt ? `Approved ${fmtDate(d.approvedAt, a.tz)}` : fmtDate(d.dueDate)}</span>
              </>
            ) : (
              <span className="text-muted">Not set</span>
            )}
          </Fact>
          <Fact label={site ? "Progress" : "Holding up"}>
            {site ? (
              <span className="text-[15px] font-semibold">{d.progress}%</span>
            ) : (
              <>
                <span className="block text-[15px] font-semibold">{holdsUp ? `${holds.length} other ${holds.length === 1 ? "drawing" : "drawings"}` : "Nothing"}</span>
                {waitsFor.length > 0 && <span className="text-xs text-overdue-ink">Waits for {waitsFor.map((w) => w.label).join(", ")}</span>}
              </>
            )}
          </Fact>
        </div>
        {!site && <Stepper template={d.template} status={d.status} signoff={!!a.settings.policies[d.template]?.pmSignoff} />}
        {d.delayReason && <p className="border-t border-line px-5 py-3 text-[13.5px]"><span className="text-muted">Reason for delay:</span> {d.delayReason}</p>}
        {(d.actions.length > 0 || d.canUpload || chase || (a.role === "pm" && d.status === "draft")) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line bg-sand-soft/45 px-5 py-4">
            {(d.canUpload || (a.role === "pm" && d.status === "draft" && TEMPLATES[d.template].hasDrawing)) && <UploadRevision id={d.id} version={d.version} number={top ? (top.status === "draft" ? top.number : top.number + 1) : 0} replacing={top?.status === "draft" && !!top.file} demo={env.DEMO_MODE} />}
            {chase && <FollowUpButton id={d.id} owner={d.owner} size="md" />}
            <ActionBar id={d.id} version={d.version} actions={d.actions} people={facets.people} me={a.userId} today={today} dueDate={d.dueDate} checklist={CHECKLIST} assigned={!!d.assigneeId} />
          </div>
        )}
        {site && d.status === "execution" && (
          <div className="border-t border-line px-5 py-4">
            <ProgressControl id={d.id} value={d.progress} />
          </div>
        )}
      </section>

      <div className="grid items-start gap-3 lg:grid-cols-[1.65fr_1fr]">
        <div className="grid gap-3">
          {TEMPLATES[d.template].hasDrawing && (
            <Card>
              <CardHead
                title="Revisions"
                note={site ? "Build only from the one marked current" : "Approved revisions are locked and cannot be replaced"}
                action={
                  <span className="flex flex-wrap justify-end gap-2">
                    {d.internal && d.revisions.filter((r) => r.file).length > 1 && (
                      <LinkButton href={`/drawings/${d.id}/compare`} size="sm" variant="secondary">
                        <GitCompareArrows /> Compare
                      </LinkButton>
                    )}
                    {!site && top?.file && (lead || d.assigneeId === a.userId) && <ShareDialog id={d.id} revisions={d.revisions.filter((r) => r.file).map((r) => ({ id: r.id, label: revLabel(r.number) }))} people={facets.people.filter((p) => ["architect", "structural", "mep"].includes(p.role) && p.id !== a.userId)} />}
                  </span>
                }
              />
              {d.revisions.length ? (
                <ol className="divide-y divide-line">
                  {d.revisions.map((r) => (
                    <li key={r.id} className={cn("py-4 first:pt-0 last:pb-0", r.status === "superseded" && "opacity-75")}>
                      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                        <span className={cn("tabular flex size-11 shrink-0 items-center justify-center rounded-xl text-[15px] font-semibold", r.status === "current" ? "bg-ink text-white" : r.lockedAt ? "bg-approved text-approved-ink" : "bg-fill")}>{revLabel(r.number)}</span>
                        <div className="min-w-0 flex-1 basis-56">
                          <p className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={REVISION_TONE[r.status]}>
                              {r.lockedAt && <Lock className="size-3" />}
                              {REVISION_STATUS_LABEL[r.status]}
                            </Badge>
                            {r.comments.open > 0 && <Badge tone="pending">{r.comments.open} open comments</Badge>}
                          </p>
                          {r.notes && <p className="mt-1.5">{r.notes}</p>}
                          <p className="mt-1 text-[12.5px] text-muted">
                            {[r.uploadedAt && `Uploaded ${fmtDate(r.uploadedAt, a.tz)}${r.uploader ? ` by ${r.uploader}` : ""}`, r.approvedAt && `Approved ${fmtDate(r.approvedAt, a.tz)} by ${r.approver}`, r.issuedAt && `Issued ${fmtDate(r.issuedAt, a.tz)}`, r.supersededAt && `Superseded ${fmtDate(r.supersededAt, a.tz)}`].filter(Boolean).join(". ") || "No file yet"}
                          </p>
                          {r.approvals.length > 1 && <p className="mt-1 text-[12.5px] text-muted">{r.approvals.map((x) => `${x.kind === "technical" ? "Technical approval" : x.kind === "pm_signoff" ? "PM sign-off" : "Discipline approval"}: ${x.by}`).join(". ")}</p>}
                          {r.file && !site && (
                            <details className="mt-1 text-[12.5px] text-muted">
                              <summary className="w-fit hover:text-ink">File details</summary>
                              <p className="mt-1 break-all">
                                {r.file.name}, {ALLOWED_EXT[r.file.ext]?.label}, {fmtBytes(r.file.size)}
                                <br />
                                SHA-256 {r.sha256}
                                <br />
                                {r.file.scan === "not_scanned" ? "Not scanned for malware" : "Malware scan passed"}
                              </p>
                            </details>
                          )}
                        </div>
                        {r.file && (
                          <span className="flex gap-1.5">
                            {(ALLOWED_EXT[r.file.ext]?.preview ?? false) && (
                              <Link href={d.internal ? `/drawings/${d.id}/review?rev=${r.number}` : `/drawings/${d.id}/view?rev=${r.number}`} className={buttonClass({ size: "sm", variant: r.status === "current" && site ? "primary" : "secondary" })}>
                                Open
                              </Link>
                            )}
                            <a href={`/api/revisions/${r.id}/file?download=1`} className={buttonClass({ size: "sm", variant: "secondary" }, "px-2.5")} aria-label={`Download ${revLabel(r.number)}`} title={r.lockedAt ? "Download the stamped copy" : "Download"}>
                              <Download />
                            </a>
                          </span>
                        )}
                      </div>
                      {r.file && !ALLOWED_EXT[r.file.ext]?.preview && <p className="mt-2 rounded-xl bg-fill px-3 py-2 text-[12.5px]">This format cannot be shown in the browser. Upload a PDF of the same revision for review.</p>}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="py-6 text-center text-[13px] text-muted">{d.internal ? "No revision has been uploaded yet." : "No revision has been shared with you yet."}</p>
              )}
              {closedForWork && !pendingRequest && d.revisions.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                  <RequestRevision id={d.id} />
                  {lead && released && <HoldToggle id={d.id} hold={d.executionHold} />}
                </div>
              )}
              {!closedForWork && lead && released && (
                <div className="mt-4 border-t border-line pt-4">
                  <HoldToggle id={d.id} hold={d.executionHold} />
                </div>
              )}
            </Card>
          )}

          <Card>
            <CardHead title="History" note={site ? undefined : "Recorded automatically. It cannot be edited"} />
            <ol className="relative grid gap-5 before:absolute before:top-2 before:bottom-2 before:left-[13px] before:w-px before:bg-line">
              {d.events.map((e) => (
                <li key={e.id} className="relative flex gap-4">
                  <Avatar name={e.actor ?? "SiteFlow"} size={27} className="z-[1] ring-4 ring-card" />
                  <div className="min-w-0 flex-1">
                    <p>
                      <span className="font-medium">{e.actor ?? "SiteFlow"}</span> <span className="text-muted">{lower(actionWords(e.action))}</span>
                      {e.revision !== null && <span className="tabular"> {revLabel(e.revision)}</span>}
                    </p>
                    {e.reason && <p className="mt-0.5 rounded-xl bg-workspace px-3 py-2 text-[13.5px]">{e.reason}</p>}
                    <p className="text-xs text-muted">
                      {[fmtDateTime(e.createdAt, a.tz), !site && stageChange(e.fromStatus, e.toStatus), !site && e.dwellSeconds && e.fromStatus ? `${fmtDuration(e.dwellSeconds * 1000)} in ${STATUS_LABEL[e.fromStatus].toLowerCase()}` : ""].filter(Boolean).join(". ")}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="grid gap-3">
          {!site && (
            <Card>
              <CardHead title="Dependencies" action={d.internal && <Link href={`/workflow?tab=graph&focus=${d.id}`} className="text-[13px] text-muted hover:text-ink hover:underline">Show as graph</Link>} />
              <DepList title="Needs first" rows={d.upstream} empty="Nothing. It can start at any time." />
              <DepList title="Waiting for this one" rows={d.downstream} empty="No other drawing depends on it." down />
              {lead && <DependencyEditor id={d.id} current={d.upstream.map((u) => ({ id: u.id, label: u.label }))} />}
            </Card>
          )}
          <Card>
            <CardHead title="Site queries" action={<LinkButton href={`/queries?new=1&item=${d.id}`} size="sm" variant="secondary"><MessageCircleQuestion /> Raise</LinkButton>} />
            {d.rfis.length ? (
              <ul className="grid gap-2.5">
                {d.rfis.map((r) => (
                  <li key={r.id}>
                    <Link href={`/queries/${r.id}`} className="flex items-start justify-between gap-3 hover:underline">
                      <span>
                        <span className="text-muted">{r.number}</span> {r.subject}
                      </span>
                      <Badge tone={RFI_TONE[r.status]}>{RFI_LABEL[r.status]}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted">No query about this drawing.</p>
            )}
          </Card>
          {(d.transmittals.length > 0 || d.shares.length > 0) && (
            <Card>
              <CardHead title={site ? "Issued to you" : "Sent to"} />
              <ul className="grid gap-3">
                {d.transmittals.map((t) => (
                  <li key={t.id + t.toId} className="flex items-center justify-between gap-3">
                    <Link href={`/transmittals/${t.id}`} className="min-w-0 hover:underline">
                      <span className="block font-medium">
                        {t.number}, {revLabel(t.revision)}
                      </span>
                      <span className="block truncate text-xs text-muted">
                        {site ? "" : `${t.to}, `}
                        {fmtDate(t.issuedAt, a.tz)}
                      </span>
                    </Link>
                    <Ack at={t.acknowledgedAt} />
                  </li>
                ))}
                {d.shares.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block font-medium">Reference {s.revision === null ? "" : revLabel(s.revision)}</span>
                      <span className="block truncate text-xs text-muted">
                        {s.to}, {fmtDate(s.sentAt, a.tz)}
                      </span>
                    </span>
                    <Ack at={s.acknowledgedAt} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {(d.internal || site) && (
            <Card>
              <CardHead title={site ? "Your site photographs" : "Other files"} action={<AttachmentButton id={d.id} kind={site ? "site_photo" : "attachment"} />} />
              {d.attachments.length ? (
                <ul className="grid gap-2">
                  {d.attachments.map((f) => (
                    <li key={f.id}>
                      <a href={`/api/files/${f.id}${ALLOWED_EXT[f.ext]?.preview ? "" : "?download=1"}`} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 hover:underline">
                        <Paperclip className="size-4 shrink-0 text-muted" />
                        <span className="min-w-0 flex-1 truncate">{f.name}</span>
                        <span className="text-xs text-muted">{fmtBytes(f.size)}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-muted">{site ? "Add photographs of the finished or disputed work." : "DWG sources, calculations and photographs go here."}</p>
              )}
            </Card>
          )}
          {!site && (
            <Card>
              <CardHead title="Details" />
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[13.5px]">
                {(
                  [
                    ["Work item", d.code],
                    ["Workflow", TEMPLATES[d.template].name],
                    ["Type", d.drawingType],
                    ["Work package", d.package],
                    ["Priority", PRIORITY_LABEL[d.priority]],
                    ["Prepared by", d.assignee],
                    ["Reviewer", d.reviewer],
                    ["Created", fmtDate(d.createdAt, a.tz)],
                    ["Started", fmtDate(d.startDate)],
                    ["In this stage", since(d.stageSince)],
                    ["In review", d.submittedAt ? since(d.submittedAt) : null],
                    ["Still to approve", d.missingApprovals.length && ["awaiting_review", "under_review", "resubmitted", "approved"].includes(d.status) ? d.missingApprovals.map((m) => (m === "technical" ? "Reviewer" : m.replace("extra:", ""))).join(", ") : null],
                  ] as const
                )
                  .filter(([, v]) => v && v !== "—")
                  .map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-muted">{k}</dt>
                      <dd className="text-right">{v}</dd>
                    </div>
                  ))}
              </dl>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-card px-5 py-4">
      <p className="mb-1.5 text-[13px] text-muted">{label}</p>
      {children}
    </div>
  );
}
const Ack = ({ at }: { at: Date | null }) => (at ? <Badge tone="approved"><Check className="size-3" /> Received</Badge> : <Badge tone="pending">Not confirmed</Badge>);
function DepList({ title, rows, empty, down }: { title: string; rows: { id: string; label: string; title: string; status: keyof typeof STATUS_LABEL; owner: string | null; satisfied: boolean; overdue: boolean }[]; empty: string; down?: boolean }) {
  return (
    <div className="mb-4">
      <p className="mb-1.5 text-[13px] text-muted">{title}</p>
      {rows.length ? (
        <ul className="grid gap-1.5">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/drawings/${r.id}`} className="flex items-start gap-2.5 rounded-xl bg-workspace px-3 py-2 hover:bg-fill">
                {!down && (r.satisfied ? <Check className="mt-0.5 size-4 shrink-0 text-approved-ink" aria-label="Ready" /> : <Ban className="mt-0.5 size-4 shrink-0 text-overdue-ink" aria-label="Not ready" />)}
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-medium">{r.label}</span>
                  <span className="block text-xs text-muted">
                    {STATUS_LABEL[r.status]}
                    {r.owner && !r.satisfied ? `, with ${r.owner}` : ""}
                    {r.overdue && <span className="text-overdue-ink">, overdue</span>}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px]">{empty}</p>
      )}
    </div>
  );
}
