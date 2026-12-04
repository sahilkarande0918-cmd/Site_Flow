import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { approvals, auditEvents, comments, db, dependencies, files, handoffs, revisionRequests, revisions, rfis, transmittalItems, transmittalRecipients, transmittals, users, workItems } from "@/server/db";
import type { Actor } from "@/server/auth/session";
import { notFound } from "@/server/errors";
import { revisionGrants } from "@/server/files";
import { revisionVisible, seesInternals, visibleItems } from "@/server/permissions";
import { selectItems } from "@/server/register";
import { visibleRfis } from "@/server/rfis";
import { loadCtx } from "@/server/workflow";
import { availableActions, missingApprovals } from "@/server/workflow-rules";

const SITE_EVENTS = ["issue", "acknowledge_issue", "start_execution", "progress", "complete", "execution_hold", "execution_release", "request_revision", "raise_rfi"];
const REFERENCE_EVENTS = [...SITE_EVENTS, "approve", "share_reference", "acknowledge_reference"];

/** Everything the drawing page shows, already limited to what this person may see. */
export async function getItemDetail(a: Actor, id: string) {
  const [[item], [row]] = await Promise.all([
    db.select().from(workItems).where(and(eq(workItems.id, id), visibleItems(a))),
    selectItems(a, sql`${visibleItems(a)} and ${workItems.id} = ${id}`, [], 1),
  ]);
  if (!item || !row) throw notFound("This drawing");
  const internal = seesInternals(a, item) || (item.template === "site_task" && item.assigneeId === a.userId);
  const uploader = sql<string | null>`(select u.name from users u where u.id = ${revisions.uploadedById})`;
  const approver = sql<string | null>`(select u.name from users u where u.id = ${revisions.approvedById})`;
  const [ctx, grants, allRevs, upstream, downstream, events, shares, sent, queries, requests, extra] = await Promise.all([
    loadCtx(db, a, item),
    revisionGrants(a, id),
    db
      .select({ r: revisions, file: { id: files.id, name: files.name, ext: files.ext, size: files.size, scan: files.scan }, uploader, approver })
      .from(revisions)
      .leftJoin(files, eq(files.id, revisions.fileId))
      .where(eq(revisions.workItemId, id))
      .orderBy(desc(revisions.number)),
    linked(a, "up", id),
    linked(a, "down", id),
    db
      .select({
        id: auditEvents.id,
        action: auditEvents.action,
        fromStatus: auditEvents.fromStatus,
        toStatus: auditEvents.toStatus,
        dwellSeconds: auditEvents.dwellSeconds,
        reason: auditEvents.reason,
        after: auditEvents.after,
        before: auditEvents.before,
        createdAt: auditEvents.createdAt,
        actor: sql<string | null>`(select u.name from users u where u.id = ${auditEvents.actorId})`,
        nextOwner: sql<string | null>`(select u.name from users u where u.id = ${auditEvents.nextOwnerId})`,
        revision: sql<number | null>`(select r.number from drawing_revisions r where r.id = ${auditEvents.revisionId})`,
      })
      .from(auditEvents)
      .where(and(eq(auditEvents.workItemId, id), internal ? undefined : inArray(auditEvents.action, a.role === "contractor" ? SITE_EVENTS : REFERENCE_EVENTS), a.role === "contractor" && !internal ? or(eq(auditEvents.actorId, a.userId), inArray(auditEvents.action, ["issue", "execution_hold", "execution_release"])) : undefined))
      .orderBy(desc(auditEvents.createdAt))
      .limit(200),
    db
      .select({ id: handoffs.id, toId: handoffs.toId, to: users.name, revision: revisions.number, sentAt: handoffs.sentAt, acknowledgedAt: handoffs.acknowledgedAt, note: handoffs.note })
      .from(handoffs)
      .innerJoin(users, eq(users.id, handoffs.toId))
      .leftJoin(revisions, eq(revisions.id, handoffs.revisionId))
      .where(and(eq(handoffs.workItemId, id), eq(handoffs.kind, "reference"), isNull(handoffs.cancelledAt), internal ? undefined : eq(handoffs.toId, a.userId)))
      .orderBy(desc(handoffs.sentAt)),
    db
      .select({ id: transmittals.id, number: transmittals.number, issuedAt: transmittals.issuedAt, purpose: transmittals.purpose, revision: revisions.number, to: users.name, toId: users.id, acknowledgedAt: transmittalRecipients.acknowledgedAt })
      .from(transmittalItems)
      .innerJoin(transmittals, eq(transmittals.id, transmittalItems.transmittalId))
      .innerJoin(transmittalRecipients, eq(transmittalRecipients.transmittalId, transmittals.id))
      .innerJoin(users, eq(users.id, transmittalRecipients.userId))
      .innerJoin(revisions, eq(revisions.id, transmittalItems.revisionId))
      .where(and(eq(transmittalItems.workItemId, id), a.role === "contractor" ? eq(transmittalRecipients.userId, a.userId) : undefined))
      .orderBy(desc(transmittals.issuedAt)),
    db.select({ id: rfis.id, number: rfis.number, subject: rfis.subject, status: rfis.status }).from(rfis).where(and(eq(rfis.workItemId, id), visibleRfis(a))).orderBy(desc(rfis.createdAt)),
    db
      .select({ q: revisionRequests, by: users.name })
      .from(revisionRequests)
      .innerJoin(users, eq(users.id, revisionRequests.requestedById))
      .where(and(eq(revisionRequests.workItemId, id), internal ? undefined : eq(revisionRequests.requestedById, a.userId)))
      .orderBy(desc(revisionRequests.createdAt)),
    db
      .select({ id: files.id, name: files.name, kind: files.kind, ext: files.ext, size: files.size, createdAt: files.createdAt, by: users.name })
      .from(files)
      .leftJoin(users, eq(users.id, files.uploadedById))
      .where(and(eq(files.workItemId, id), eq(files.status, "ready"), internal ? inArray(files.kind, ["attachment", "site_photo"]) : and(eq(files.kind, "site_photo"), eq(files.uploadedById, a.userId))))
      .orderBy(desc(files.createdAt)),
  ]);
  const visible = allRevs.filter(({ r }) => revisionVisible(a, item, r, grants));
  const revIds = visible.map(({ r }) => r.id);
  const [signed, openComments] = await Promise.all([
    revIds.length
      ? db.select({ revisionId: approvals.revisionId, kind: approvals.kind, by: users.name, at: approvals.createdAt, remarks: approvals.remarks }).from(approvals).innerJoin(users, eq(users.id, approvals.userId)).where(inArray(approvals.revisionId, revIds)).orderBy(asc(approvals.createdAt))
      : [],
    internal
      ? db.select({ revisionId: comments.revisionId, n: sql<number>`count(*)::int`, open: sql<number>`count(*) filter (where ${comments.resolvedAt} is null and ${comments.parentId} is null)::int` }).from(comments).where(and(eq(comments.workItemId, id), isNull(comments.rfiId))).groupBy(comments.revisionId)
      : [],
  ]);
  const contractor = a.role === "contractor" && item.template !== "site_task";
  return {
    ...row,
    version: item.version,
    discipline: item.discipline,
    template: item.template,
    assigneeId: item.assigneeId,
    reviewerId: contractor ? null : item.reviewerId,
    workPackageId: item.workPackageId,
    releasedRevisionId: item.releasedRevisionId,
    internal,
    /** Contractors are told a change is coming, not how it is progressing. */
    changeInProgress: !!item.releasedRevisionId && !["issued", "execution", "completed"].includes(item.status),
    actions: contractor && !["issued", "execution"].includes(item.status) ? [] : availableActions(a, ctx),
    missingApprovals: internal && !contractor ? missingApprovals(ctx) : [],
    canUpload: item.assigneeId === a.userId && item.template !== "site_task" && ["assigned", "in_progress", "changes_requested"].includes(item.status),
    myAckPending: sent.find((s) => s.toId === a.userId && !s.acknowledgedAt) ?? null,
    myReferencePending: shares.find((s) => s.toId === a.userId && !s.acknowledgedAt) ?? null,
    revisions: visible.map(({ r, file, uploader: by, approver: ok }) => ({
      id: r.id,
      number: r.number,
      status: r.status,
      notes: contractor ? "" : r.notes,
      sha256: r.sha256,
      checklist: r.checklist,
      uploadedAt: r.uploadedAt,
      submittedAt: contractor ? null : r.submittedAt,
      decidedAt: r.decidedAt,
      approvedAt: r.approvedAt,
      lockedAt: r.lockedAt,
      issuedAt: r.issuedAt,
      supersededAt: r.supersededAt,
      uploader: contractor ? null : by,
      approver: ok,
      file,
      approvals: contractor ? [] : signed.filter((s) => s.revisionId === r.id),
      comments: openComments.find((c) => c.revisionId === r.id) ?? { n: 0, open: 0 },
    })),
    upstream,
    downstream,
    events,
    shares,
    transmittals: sent,
    rfis: queries,
    requests: requests.map(({ q, by }) => ({ ...q, by })),
    attachments: extra,
  };
}
export type ItemDetail = Awaited<ReturnType<typeof getItemDetail>>;

/** Direct dependencies in one direction, only those this person may know about. */
async function linked(a: Actor, dir: "up" | "down", id: string) {
  if (a.role === "contractor") return [];
  const rows = await selectItems(
    a,
    sql`${visibleItems(a)} and ${workItems.id} in (${db
      .select({ id: dir === "up" ? dependencies.dependsOnId : dependencies.workItemId })
      .from(dependencies)
      .where(eq(dir === "up" ? dependencies.workItemId : dependencies.dependsOnId, id))})`,
    [asc(workItems.code)],
    40,
  );
  const shared = rows.length ? await db.select({ id: workItems.id, s: workItems.sharedForDesignAt }).from(workItems).where(inArray(workItems.id, rows.map((r) => r.id))) : [];
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    title: r.title,
    status: r.status,
    owner: r.owner,
    dueDate: r.dueDate,
    overdue: r.overdue,
    satisfied: r.released || !!shared.find((x) => x.id === r.id)?.s || ["final_locked", "awaiting_issue", "issued", "execution", "completed", "cancelled"].includes(r.status),
  }));
}

/** Comment threads of one revision for the review workspace. */
export async function revisionComments(a: Actor, itemId: string, revisionId: string) {
  const [item] = await db.select().from(workItems).where(and(eq(workItems.id, itemId), visibleItems(a)));
  if (!item || !seesInternals(a, item)) return [];
  return db
    .select({
      id: comments.id,
      parentId: comments.parentId,
      body: comments.body,
      page: comments.page,
      shape: comments.shape,
      authorId: comments.authorId,
      author: users.name,
      createdAt: comments.createdAt,
      resolvedAt: comments.resolvedAt,
      resolvedBy: sql<string | null>`(select u.name from users u where u.id = ${comments.resolvedById})`,
    })
    .from(comments)
    .innerJoin(users, eq(users.id, comments.authorId))
    .where(and(eq(comments.revisionId, revisionId), eq(comments.workItemId, itemId)))
    .orderBy(asc(comments.createdAt));
}
export type ReviewComment = Awaited<ReturnType<typeof revisionComments>>[number];
