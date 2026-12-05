import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  approvals,
  comments,
  db,
  handoffs,
  projectMembers,
  revisions,
  transmittalItems,
  transmittalRecipients,
  type Tx,
  type WorkItem,
  workItems,
} from "@/server/db";
import { audit } from "@/server/audit";
import { enqueue, syncReminders } from "@/server/automation/schedule";
import type { Actor } from "@/server/auth/session";
import { AppError, conflict, forbidden, notFound } from "@/server/errors";
import { membersByRole, notify } from "@/server/notify";
import { visibleItems } from "@/server/permissions";
import {
  ACTIONS,
  approvalKindFor,
  type Ctx,
  missingApprovals,
  nextAction,
  policyFor,
  preparerRoles,
  refusal,
} from "@/server/workflow-rules";
import { APPROVED_OR_LATER, CHECKLIST, type Role, ROLE_LABEL, revLabel, type Status } from "@/lib/domain";
import { fmtDate, todayIn } from "@/lib/time";

export const itemLabel = (i: Pick<WorkItem, "drawingNumber" | "code">) => i.drawingNumber ?? i.code;
export const itemLink = (id: string) => `/drawings/${id}`;

/** Loads and locks a work item the actor may see. Every state change starts here, so they run one at a time per item. */
export async function lockItem(tx: Tx, actor: Actor, id: string, expectedVersion?: number): Promise<WorkItem> {
  const [item] = await tx
    .select()
    .from(workItems)
    .where(and(eq(workItems.id, id), visibleItems(actor)))
    .for("update");
  if (!item) throw notFound("This work item");
  if (expectedVersion !== undefined && expectedVersion !== item.version)
    throw conflict("Someone else has just updated this item. Refresh to see the latest state.");
  return item;
}

export async function latestRevision(tx: Pick<Tx, "select">, workItemId: string) {
  const [r] = await tx
    .select()
    .from(revisions)
    .where(eq(revisions.workItemId, workItemId))
    .orderBy(desc(revisions.number))
    .limit(1);
  return r ?? null;
}

export async function loadCtx(tx: Pick<Tx, "select">, actor: Actor, item: WorkItem) {
  const latest = await latestRevision(tx, item.id);
  const done = latest
    ? await tx.select({ kind: approvals.kind }).from(approvals).where(eq(approvals.revisionId, latest.id))
    : [];
  const [reviewer] = item.reviewerId
    ? await tx
        .select({ role: projectMembers.role })
        .from(projectMembers)
        .where(and(eq(projectMembers.projectId, item.projectId), eq(projectMembers.userId, item.reviewerId)))
    : [];
  let acknowledgedIssue = false;
  if (item.releasedRevisionId && actor.role === "contractor") {
    const rows = await tx
      .select({ ack: transmittalRecipients.acknowledgedAt })
      .from(transmittalItems)
      .innerJoin(transmittalRecipients, eq(transmittalRecipients.transmittalId, transmittalItems.transmittalId))
      .where(
        and(
          eq(transmittalItems.revisionId, item.releasedRevisionId),
          eq(transmittalRecipients.userId, actor.userId),
        ),
      );
    acknowledgedIssue = rows.some((r) => r.ack);
  }
  return {
    item,
    latest,
    approvals: done.map((d) => d.kind),
    policy: policyFor(actor.settings, item.template),
    reviewerRole: reviewer?.role ?? null,
    acknowledgedIssue,
  } satisfies Ctx;
}

const NEW_DUTY = ["assign", "reassign", "reopen", "submit", "request_changes"];
type Move = {
  action: string;
  to: Status;
  ownerId?: string | null; // omitted = unchanged
  reason?: string | null;
  revisionId?: string | null;
  set?: Partial<typeof workItems.$inferInsert>;
};
/** The only place a work item's status or owner changes. State, history row and reminders are written together. */
export async function move(tx: Tx, actor: Actor, item: WorkItem, m: Move): Promise<WorkItem> {
  const now = new Date();
  const ownerId = m.ownerId === undefined ? item.ownerId : m.ownerId;
  const [next] = await tx
    .update(workItems)
    .set({
      ...m.set,
      status: m.to,
      ownerId,
      // The clock restarts with every new duty, also when the Architect submits a drawing to themself.
      ownerSince: ownerId !== item.ownerId || NEW_DUTY.includes(m.action) ? now : item.ownerSince,
      stageSince: m.to !== item.status ? now : item.stageSince,
      version: sql`${workItems.version} + 1`,
      updatedAt: now,
    })
    .where(eq(workItems.id, item.id))
    .returning();
  await audit(tx, actor, {
    action: m.action,
    resource: "work_item",
    resourceId: item.id,
    workItemId: item.id,
    revisionId: m.revisionId ?? null,
    fromStatus: item.status,
    toStatus: m.to,
    prevOwnerId: item.ownerId,
    nextOwnerId: ownerId,
    dwellSeconds: m.to !== item.status ? Math.round((now.getTime() - item.stageSince.getTime()) / 1000) : null,
    dueDate: next!.dueDate,
    reason: m.reason || null,
  });
  await syncReminders(tx, next!, actor.settings, actor.tz);
  return next!;
}

/** Sends an item to its assignee and starts the acknowledgement clock. Assigning to yourself needs no acknowledgement. */
export async function sendToAssignee(
  tx: Tx,
  actor: Actor,
  item: WorkItem,
  o: { assigneeId: string; action: string; reason?: string; set?: Move["set"]; revisionId?: string | null },
): Promise<WorkItem> {
  const self = o.assigneeId === actor.userId;
  const now = new Date();
  const next = await move(tx, actor, item, {
    action: o.action,
    to: self ? "assigned" : "awaiting_ack",
    ownerId: o.assigneeId,
    reason: o.reason,
    revisionId: o.revisionId,
    set: { startDate: item.startDate ?? todayIn(actor.tz), ...o.set, assigneeId: o.assigneeId },
  });
  await tx
    .update(handoffs)
    .set({ cancelledAt: now })
    .where(
      and(
        eq(handoffs.workItemId, item.id),
        eq(handoffs.kind, "assignment"),
        isNull(handoffs.acknowledgedAt),
        isNull(handoffs.cancelledAt),
      ),
    );
  await tx.insert(handoffs).values({
    projectId: item.projectId,
    workItemId: item.id,
    revisionId: o.revisionId ?? null,
    kind: "assignment",
    fromId: actor.userId,
    toId: o.assigneeId,
    note: o.reason ?? "",
    acknowledgedAt: self ? now : null,
  });
  if (!self)
    await notify(tx, {
      projectId: item.projectId,
      to: [o.assigneeId],
      group: "assignment",
      type: o.action === "reopen" ? "revision_authorised" : "assigned",
      title: `${itemLabel(item)} is now with you`,
      body: [
        `${item.title}.`,
        o.reason,
        next.dueDate && `Due ${fmtDate(next.dueDate)}.`,
        "Please acknowledge receipt.",
      ]
        .filter(Boolean)
        .join(" "),
      link: itemLink(item.id),
      workItemId: item.id,
      key: `assigned:${item.id}:${next.version}`,
    });
  return next;
}

export const transitionInput = z.object({
  action: z.enum(ACTIONS),
  version: z.number().int(),
  reason: z.string().trim().max(2000).optional(),
  infoFromId: z.uuid().optional(),
  dueDate: z.iso.date().optional(),
  checklist: z.array(z.boolean()).max(CHECKLIST.length).optional(),
});
export type TransitionInput = z.infer<typeof transitionInput>;

export const transition = (actor: Actor, id: string, input: TransitionInput) =>
  db.transaction((tx) => applyTransition(tx, actor, id, input));

async function applyTransition(tx: Tx, actor: Actor, id: string, input: TransitionInput): Promise<WorkItem> {
  const item = await lockItem(tx, actor, id, input.version);
  const ctx = await loadCtx(tx, actor, item);
  const no = refusal(input.action, actor, ctx);
  if (no) throw new AppError(no.message, no.status, no.status === 403 ? "forbidden" : "not_allowed");
  const reason = input.reason ?? "";
  const label = itemLabel(item);
  const pms = () => membersByRole(tx, item.projectId, "pm");
  const say = (
    to: (string | null)[],
    n: { group: "assignment" | "review" | "approval"; type: string; title: string; body?: string },
  ) =>
    notify(tx, {
      projectId: item.projectId,
      to: to.filter((u) => u !== actor.userId),
      ...n,
      link: itemLink(item.id),
      workItemId: item.id,
      key: `${n.type}:${item.id}:${item.version + 1}`,
    });
  const simple = (to: Status, set?: Move["set"]) =>
    move(tx, actor, item, { action: input.action, to, reason, revisionId: ctx.latest?.id, set });

  switch (input.action) {
    case "assign": {
      if (!item.assigneeId) throw new AppError("Choose a responsible person first.");
      return sendToAssignee(tx, actor, item, { assigneeId: item.assigneeId, action: "assign", reason });
    }
    case "acknowledge": {
      await tx
        .update(handoffs)
        .set({ acknowledgedAt: new Date() })
        .where(
          and(
            eq(handoffs.workItemId, item.id),
            eq(handoffs.kind, "assignment"),
            eq(handoffs.toId, actor.userId),
            isNull(handoffs.acknowledgedAt),
            isNull(handoffs.cancelledAt),
          ),
        );
      return simple("assigned");
    }
    case "start":
      return simple("in_progress");
    case "request_info": {
      need(reason, "Describe what information is missing.");
      const from = input.infoFromId ?? (await pms())[0];
      if (!from || from === actor.userId) throw new AppError("Choose who should provide the information.");
      await assertMember(tx, item.projectId, from);
      const next = await move(tx, actor, item, {
        action: "request_info",
        to: "waiting_info",
        ownerId: from,
        reason,
        set: { resumeStatus: item.status, delayReason: reason },
      });
      await say([from, ...(await pms())], {
        group: "assignment",
        type: "info_requested",
        title: `${label}: information needed`,
        body: reason,
      });
      return next;
    }
    case "provide_info": {
      need(reason, "Write the information you are providing.");
      const next = await move(tx, actor, item, {
        action: "provide_info",
        to: item.resumeStatus ?? "in_progress",
        ownerId: item.assigneeId,
        reason,
        set: { resumeStatus: null, delayReason: null },
      });
      await say([item.assigneeId], {
        group: "assignment",
        type: "info_provided",
        title: `${label}: information received`,
        body: reason,
      });
      return next;
    }
    case "submit": {
      const rev = ctx.latest!;
      const now = new Date();
      const reviewer = item.reviewerId ?? (await membersByRole(tx, item.projectId, "architect"))[0];
      if (!reviewer) throw new AppError("No reviewer is set. Ask the Project Manager to choose one.");
      if (item.template === "independent_review" && reviewer === item.assigneeId)
        throw new AppError("An independent review needs a reviewer other than the preparer.");
      await tx.update(revisions).set({ status: "under_review", submittedAt: now }).where(eq(revisions.id, rev.id));
      const next = await move(tx, actor, item, {
        action: "submit",
        to: item.status === "changes_requested" ? "resubmitted" : "awaiting_review",
        ownerId: reviewer,
        reason,
        revisionId: rev.id,
        set: { submittedAt: now, reviewerId: reviewer, delayReason: null },
      });
      await say([reviewer], {
        group: "review",
        type: "review_requested",
        title: `Review ${label} ${revLabel(rev.number)}`,
        body: [`${actor.name} submitted ${item.title}.`, reason || rev.notes].filter(Boolean).join(" "),
      });
      return next;
    }
    case "start_review":
      return move(tx, actor, item, {
        action: "start_review",
        to: "under_review",
        ownerId: actor.userId,
        revisionId: ctx.latest!.id,
        set: { reviewerId: actor.userId },
      });
    case "request_changes": {
      const rev = ctx.latest!;
      const open = await tx
        .select({ body: comments.body })
        .from(comments)
        .where(and(eq(comments.revisionId, rev.id), isNull(comments.parentId), isNull(comments.resolvedAt)))
        .orderBy(comments.createdAt);
      need(reason || open.length, "Add a comment on the drawing or write what needs correcting.");
      await tx
        .update(revisions)
        .set({ status: "changes_requested", decidedAt: new Date(), checklist: input.checklist ?? rev.checklist })
        .where(eq(revisions.id, rev.id));
      const next = await move(tx, actor, item, {
        action: "request_changes",
        to: "changes_requested",
        ownerId: item.assigneeId,
        reason: reason || `${open.length} open comment${open.length === 1 ? "" : "s"} on the drawing`,
        revisionId: rev.id,
        set: { submittedAt: null, dueDate: input.dueDate ?? item.dueDate },
      });
      const summary = open
        .slice(0, 5)
        .map((c, n) => `${n + 1}. ${c.body.slice(0, 140)}`)
        .join("\n");
      await say([item.assigneeId], {
        group: "review",
        type: "changes_requested",
        title: `${label} ${revLabel(rev.number)}: correction requested`,
        body: [reason, summary, next.dueDate && `Due ${fmtDate(next.dueDate)}`].filter(Boolean).join("\n"),
      });
      return next;
    }
    case "approve": {
      const rev = ctx.latest!;
      const kind = approvalKindFor(actor, ctx)!;
      await tx.insert(approvals).values({ revisionId: rev.id, kind, userId: actor.userId, remarks: reason });
      const left = missingApprovals({ ...ctx, approvals: [...ctx.approvals, kind] });
      const checklist = input.checklist ?? rev.checklist;
      if (left.length) {
        const role = left[0]!.slice("extra:".length) as Role;
        const [who] = await membersByRole(tx, item.projectId, role);
        if (!who) throw new AppError(`Project policy needs approval from a ${ROLE_LABEL[role]}, but there is none.`);
        await tx.update(revisions).set({ checklist }).where(eq(revisions.id, rev.id));
        const next = await move(tx, actor, item, {
          action: "approve",
          to: "approved",
          ownerId: who,
          reason,
          revisionId: rev.id,
        });
        await say([who], {
          group: "review",
          type: "approval_needed",
          title: `${label}: your approval is needed`,
          body: item.title,
        });
        return next;
      }
      const now = new Date();
      await tx
        .update(revisions)
        .set({
          status: "approved",
          decidedAt: now,
          approvedAt: now,
          lockedAt: now,
          approvedById: actor.userId,
          verifyToken: randomBytes(16).toString("hex"),
          checklist,
        })
        .where(eq(revisions.id, rev.id));
      const managers = await pms();
      const next = await move(tx, actor, item, {
        action: "approve",
        to: ctx.policy.pmSignoff ? "final_locked" : "awaiting_issue",
        ownerId: managers[0] ?? actor.userId,
        reason,
        revisionId: rev.id,
        set: { approvedAt: now, submittedAt: null },
      });
      await say([item.assigneeId], {
        group: "approval",
        type: "approved",
        title: `${label} ${revLabel(rev.number)} approved and locked`,
        body: reason || item.title,
      });
      await say(managers, {
        group: "approval",
        type: "ready_to_issue",
        title: ctx.policy.pmSignoff ? `${label}: sign-off needed before issue` : `${label} is ready to issue`,
        body: `${item.title}. ${nextAction(next)}.`,
      });
      return next;
    }
    case "sign_off":
      await tx
        .insert(approvals)
        .values({ revisionId: ctx.latest!.id, kind: "pm_signoff", userId: actor.userId, remarks: reason });
      return simple("awaiting_issue");
    case "start_execution":
      return move(tx, actor, item, { action: "start_execution", to: "execution", revisionId: item.releasedRevisionId });
    case "complete": {
      const next = await move(tx, actor, item, {
        action: "complete",
        to: "completed",
        ownerId: null,
        reason,
        revisionId: item.releasedRevisionId,
        set: { progress: 100, completedAt: new Date() },
      });
      await say(await pms(), {
        group: "approval",
        type: "completed",
        title: `${label} completed`,
        body: reason || item.title,
      });
      return next;
    }
    case "hold": {
      need(reason, "Give a reason for the hold.");
      const next = await simple("on_hold", { resumeStatus: item.status, delayReason: reason });
      await say([item.ownerId], { group: "assignment", type: "on_hold", title: `${label} is on hold`, body: reason });
      return next;
    }
    case "resume": {
      const next = await simple(item.resumeStatus ?? "in_progress", { resumeStatus: null, delayReason: null });
      await say([item.ownerId], {
        group: "assignment",
        type: "resumed",
        title: `${label} has resumed`,
        body: nextAction(next),
      });
      return next;
    }
    case "cancel":
      need(reason, "Give a reason for cancelling.");
      return move(tx, actor, item, { action: "cancel", to: "cancelled", ownerId: null, reason });
  }
}

export function need(v: unknown, message: string) {
  if (!v) throw new AppError(message, 422, "validation");
}
export async function assertMember(tx: Pick<Tx, "select">, projectId: string, userId: string, roles?: Role[] | null) {
  const [m] = await tx
    .select({ role: projectMembers.role })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
  if (!m) throw new AppError("That person is not a member of this project.");
  if (roles && !roles.includes(m.role))
    throw new AppError(`Choose a person with this role: ${roles.map((r) => ROLE_LABEL[r]).join(" or ")}.`);
  return m.role;
}

// --- Sharing a drawing as a design reference ---

export const shareInput = z.object({
  revisionId: z.uuid(),
  toIds: z.array(z.uuid()).min(1, "Choose at least one person").max(20),
  note: z.string().trim().max(1000).default(""),
});
export const shareReference = (actor: Actor, id: string, input: z.infer<typeof shareInput>) =>
  db.transaction(async (tx) => {
    const item = await lockItem(tx, actor, id);
    if (actor.role !== "pm" && actor.role !== "architect" && item.assigneeId !== actor.userId) throw forbidden();
    const [rev] = await tx
      .select()
      .from(revisions)
      .where(and(eq(revisions.id, input.revisionId), eq(revisions.workItemId, id)));
    if (!rev?.fileId) throw new AppError("Upload a drawing before sharing it.");
    const toIds = [...new Set(input.toIds)].filter((t) => t !== actor.userId);
    for (const to of toIds) await assertMember(tx, item.projectId, to, ["architect", "structural", "mep"]);
    need(toIds.length, "Choose at least one other person.");
    const rows = await tx
      .insert(handoffs)
      .values(
        toIds.map((toId) => ({
          projectId: item.projectId,
          workItemId: id,
          revisionId: rev.id,
          kind: "reference" as const,
          fromId: actor.userId,
          toId,
          note: input.note,
        })),
      )
      .returning();
    await tx
      .update(workItems)
      .set({
        sharedForDesignAt: item.sharedForDesignAt ?? new Date(),
        version: sql`${workItems.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(workItems.id, id));
    await audit(tx, actor, {
      action: "share_reference",
      resource: "work_item",
      resourceId: id,
      workItemId: id,
      revisionId: rev.id,
      reason: input.note || null,
      after: { to: toIds },
    });
    await notify(tx, {
      projectId: item.projectId,
      to: toIds,
      group: "assignment",
      type: "reference_shared",
      title: `${itemLabel(item)} ${revLabel(rev.number)} shared with you`,
      body: [`${item.title}.`, input.note, "Please acknowledge receipt."].filter(Boolean).join(" "),
      link: itemLink(id),
      workItemId: id,
      key: `ref:${rows[0]!.id}`,
    });
    const due = new Date(Date.now() + actor.settings.ackSlaHours * 3_600_000);
    await enqueue(
      tx,
      item.projectId,
      rows.map((h) => ({ type: "ref_ack", key: `ref_ack:${h.id}`, runAt: due, payload: { handoffId: h.id } })),
      id,
    );
  });

export const acknowledgeReference = (actor: Actor, handoffId: string) =>
  db.transaction(async (tx) => {
    const [h] = await tx
      .update(handoffs)
      .set({ acknowledgedAt: new Date() })
      .where(
        and(
          eq(handoffs.id, handoffId),
          eq(handoffs.toId, actor.userId),
          eq(handoffs.projectId, actor.projectId),
          eq(handoffs.kind, "reference"),
          isNull(handoffs.acknowledgedAt),
        ),
      )
      .returning();
    if (!h) throw notFound("This handoff");
    await audit(tx, actor, {
      action: "acknowledge_reference",
      resource: "handoff",
      resourceId: h.id,
      workItemId: h.workItemId,
      revisionId: h.revisionId,
    });
  });

// --- Progress on site ---

export const progressInput = z.object({
  progress: z.number().int().min(0).max(100),
  note: z.string().trim().max(1000).default(""),
});
export const updateProgress = (actor: Actor, id: string, input: z.infer<typeof progressInput>) =>
  db.transaction(async (tx) => {
    const item = await lockItem(tx, actor, id);
    if (item.status !== "execution" || item.ownerId !== actor.userId)
      throw forbidden("Progress can be updated by the contractor while execution is running.");
    if (item.executionHold) throw conflict("This drawing is on hold for execution.");
    await tx
      .update(workItems)
      .set({ progress: input.progress, updatedAt: new Date(), version: sql`${workItems.version} + 1` })
      .where(eq(workItems.id, id));
    await audit(tx, actor, {
      action: "progress",
      resource: "work_item",
      resourceId: id,
      workItemId: id,
      revisionId: item.releasedRevisionId,
      before: { progress: item.progress },
      after: { progress: input.progress },
      reason: input.note || null,
    });
  });

// --- PM controls on one or many items. There is deliberately no bulk approval. ---

export const bulkInput = z.object({
  ids: z.array(z.uuid()).min(1).max(200),
  op: z.discriminatedUnion("type", [
    z.object({ type: z.literal("assign"), assigneeId: z.uuid() }),
    z.object({
      type: z.literal("deadline"),
      dueDate: z.iso.date(),
      reason: z.string().trim().max(500).default(""),
    }),
    z.object({ type: z.literal("send") }),
    z.object({ type: z.literal("remind"), message: z.string().trim().max(1000).default("") }),
  ]),
});
export const bulkUpdate = (actor: Actor, { ids, op }: z.infer<typeof bulkInput>) =>
  db.transaction(async (tx) => {
    if (actor.role !== "pm") throw forbidden("Only the Project Manager can change several items at once.");
    const role = op.type === "assign" ? await assertMember(tx, actor.projectId, op.assigneeId) : null;
    const skipped: string[] = [];
    let done = 0;
    const list = await tx
      .select()
      .from(workItems)
      .where(and(inArray(workItems.id, ids), visibleItems(actor)))
      .orderBy(workItems.id)
      .for("update");
    for (const item of list) {
      const why =
        op.type === "assign"
          ? await assignOne(op.assigneeId, role!, item)
          : op.type === "send"
            ? await sendDraft(item)
            : op.type === "deadline"
              ? await moveDeadline(op.dueDate, op.reason, item)
              : await followUp(op.message, item);
      if (why) skipped.push(`${itemLabel(item)}: ${why}`);
      else done++;
    }
    return { done, skipped };

    function locked(i: WorkItem) {
      return [...APPROVED_OR_LATER, "approved", "cancelled"].includes(i.status);
    }
    async function assignOne(assigneeId: string, r: Role, item: WorkItem): Promise<string | null> {
      if (locked(item)) return "already approved or closed";
      if (["awaiting_review", "under_review", "resubmitted"].includes(item.status)) return "is being reviewed";
      const ok = preparerRoles(item);
      if (ok && !ok.includes(r)) return `needs a ${ok.map((x) => ROLE_LABEL[x]).join(" or ")}`;
      if (item.assigneeId === assigneeId && item.status !== "draft") return "already with this person";
      await sendToAssignee(tx, actor, item, { assigneeId, action: item.status === "draft" ? "assign" : "reassign" });
      return null;
    }
    async function sendDraft(item: WorkItem): Promise<string | null> {
      if (item.status !== "draft") return "already sent";
      if (!item.assigneeId) return "has no responsible person";
      await sendToAssignee(tx, actor, item, { assigneeId: item.assigneeId, action: "assign" });
      return null;
    }
    async function moveDeadline(dueDate: string, reason: string, item: WorkItem): Promise<string | null> {
      if (locked(item)) return "already approved or closed";
      const [next] = await tx
        .update(workItems)
        .set({ dueDate, version: sql`${workItems.version} + 1`, updatedAt: new Date() })
        .where(eq(workItems.id, item.id))
        .returning();
      await audit(tx, actor, {
        action: "change_deadline",
        resource: "work_item",
        resourceId: item.id,
        workItemId: item.id,
        before: { dueDate: item.dueDate },
        after: { dueDate },
        reason: reason || null,
      });
      await syncReminders(tx, next!, actor.settings, actor.tz);
      if (item.status !== "draft" && item.ownerId !== actor.userId)
        await notify(tx, {
          projectId: item.projectId,
          to: [item.ownerId],
          group: "deadline",
          type: "deadline_changed",
          title: `${itemLabel(item)}: deadline is now ${fmtDate(dueDate)}`,
          body: reason || item.title,
          link: itemLink(item.id),
          workItemId: item.id,
          key: `deadline:${item.id}:${next!.version}`,
        });
      return null;
    }
    async function followUp(message: string, item: WorkItem): Promise<string | null> {
      if (!item.ownerId || ["draft", "completed", "cancelled"].includes(item.status)) return "nobody is waiting to act";
      await audit(tx, actor, {
        action: "follow_up",
        resource: "work_item",
        resourceId: item.id,
        workItemId: item.id,
        nextOwnerId: item.ownerId,
        reason: message || null,
      });
      await notify(tx, {
        projectId: item.projectId,
        to: [item.ownerId],
        group: "deadline",
        type: "follow_up",
        title: `Follow-up from ${actor.name}: ${itemLabel(item)}`,
        body: message || `${item.title}. ${nextAction(item)}${item.dueDate ? `, due ${fmtDate(item.dueDate)}` : ""}.`,
        link: itemLink(item.id),
        workItemId: item.id,
        key: `followup:${item.id}:${Date.now()}`,
      });
      return null;
    }
  });
