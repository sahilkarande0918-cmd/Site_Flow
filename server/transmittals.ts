import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  projects,
  revisionRequests,
  revisions,
  transmittalItems,
  transmittalRecipients,
  transmittals,
  type Tx,
  users,
  type WorkItem,
  workItems,
} from "@/server/db";
import { audit } from "@/server/audit";
import { enqueue } from "@/server/automation/schedule";
import type { Actor } from "@/server/auth/session";
import { AppError, conflict, forbidden, notFound } from "@/server/errors";
import { membersByRole, notify } from "@/server/notify";
import { ownDiscipline, seesWholeProject } from "@/server/permissions";
import { assertMember, itemLabel, itemLink, latestRevision, lockItem, move, need, sendToAssignee } from "@/server/workflow";
import { APPROVED_OR_LATER, revLabel } from "@/lib/domain";

type Counter = "workItemSeq" | "rfiSeq" | "transmittalSeq" | "meetingSeq";
/** Next human-readable number. The row lock makes numbers unique and gap-free under concurrency. */
export async function nextNumber(tx: Tx, projectId: string, counter: Counter, by = 1): Promise<number> {
  const [p] = await tx
    .update(projects)
    .set({ [counter]: sql`${projects[counter]} + ${by}` })
    .where(eq(projects.id, projectId))
    .returning({ n: projects[counter] });
  return p!.n;
}
export const numbered = (prefix: string, n: number) => `${prefix}-${String(n).padStart(4, "0")}`;

export const PURPOSES = ["For construction", "For information", "For tender", "As built"] as const;
export const issueInput = z.object({
  workItemIds: z.array(z.uuid()).min(1, "Choose at least one drawing").max(100),
  recipientIds: z.array(z.uuid()).min(1, "Choose at least one recipient").max(20),
  purpose: z.enum(PURPOSES),
  notes: z.string().trim().max(2000).default(""),
});

/**
 * Issues controlled revisions to site in one transaction: the transmittal, its exact revisions and recipients, and the
 * change of each drawing's current revision. The previous revision is superseded only here, when its replacement is out.
 */
export const issueTransmittal = (actor: Actor, input: z.infer<typeof issueInput>) =>
  db.transaction(async (tx) => {
    if (actor.role !== "pm" && actor.role !== "architect")
      throw forbidden("Only the Project Manager or Architect can issue controlled drawings.");
    const recipients = [...new Set(input.recipientIds)];
    for (const r of recipients) await assertMember(tx, actor.projectId, r, ["contractor"]);
    const [t] = await tx
      .insert(transmittals)
      .values({
        orgId: actor.orgId,
        projectId: actor.projectId,
        number: numbered("TR", await nextNumber(tx, actor.projectId, "transmittalSeq")),
        purpose: input.purpose,
        notes: input.notes,
        issuedById: actor.userId,
        verifyToken: randomBytes(16).toString("hex"),
      })
      .returning();
    const labels: string[] = [];
    for (const id of [...new Set(input.workItemIds)].sort()) {
      const item = await lockItem(tx, actor, id);
      labels.push(await issueOne(tx, actor, item, t!, recipients[0]!, input.purpose));
    }
    await tx.insert(transmittalRecipients).values(recipients.map((userId) => ({ transmittalId: t!.id, userId })));
    await audit(tx, actor, {
      action: "issue_transmittal",
      resource: "transmittal",
      resourceId: t!.id,
      after: { number: t!.number, drawings: labels, recipients },
      reason: input.notes || null,
    });
    await notify(tx, {
      projectId: actor.projectId,
      to: recipients,
      group: "approval",
      type: "issued",
      title: `${t!.number}: ${labels.length === 1 ? labels[0] : `${labels.length} drawings`} issued to you`,
      body: `${input.purpose}. ${labels.slice(0, 8).join(", ")}${labels.length > 8 ? " and more" : ""}. Please acknowledge receipt.`,
      link: `/transmittals/${t!.id}`,
      key: `issued:${t!.id}`,
    });
    const ack = Date.now() + actor.settings.ackSlaHours * 3_600_000;
    await enqueue(tx, actor.projectId, [
      { type: "tr_ack", key: `tr_ack:${t!.id}:1`, runAt: new Date(ack), payload: { transmittalId: t!.id, step: 1 } },
      {
        type: "tr_ack",
        key: `tr_ack:${t!.id}:2`,
        runAt: new Date(ack + actor.settings.ackSlaHours * 3_600_000),
        payload: { transmittalId: t!.id, step: 2 },
      },
    ]);
    return t!;
  });

async function issueOne(
  tx: Tx,
  actor: Actor,
  item: WorkItem,
  t: typeof transmittals.$inferSelect,
  contractorId: string,
  purpose: string,
): Promise<string> {
  const latest = await latestRevision(tx, item.id);
  const fresh = item.status === "awaiting_issue";
  if (item.status === "final_locked") throw conflict(`${itemLabel(item)} still needs the PM coordination sign-off.`);
  const revId = fresh ? latest!.id : item.releasedRevisionId;
  if (!revId || (!fresh && !["issued", "execution", "completed"].includes(item.status)))
    throw conflict(`${itemLabel(item)} does not have an approved revision ready to issue.`);
  const [rev] = await tx.select().from(revisions).where(eq(revisions.id, revId));
  if (!rev?.lockedAt) throw conflict(`${itemLabel(item)} is not approved and locked.`);
  await tx.insert(transmittalItems).values({ transmittalId: t.id, workItemId: item.id, revisionId: revId });
  const label = `${itemLabel(item)} ${revLabel(rev.number)}`;
  if (!fresh) return label; // another copy of the revision already on site
  const now = new Date();
  if (item.releasedRevisionId && item.releasedRevisionId !== revId) {
    await tx
      .update(revisions)
      .set({ status: "superseded", supersededAt: now })
      .where(eq(revisions.id, item.releasedRevisionId));
    const holders = await tx
      .selectDistinct({ id: transmittalRecipients.userId })
      .from(transmittalItems)
      .innerJoin(transmittalRecipients, eq(transmittalRecipients.transmittalId, transmittalItems.transmittalId))
      .where(eq(transmittalItems.revisionId, item.releasedRevisionId));
    await notify(tx, {
      projectId: item.projectId,
      to: holders.map((h) => h.id),
      group: "approval",
      type: "superseded",
      title: `${itemLabel(item)}: earlier revision superseded`,
      body: `${revLabel(rev.number)} replaces the copy you hold. Withdraw old prints from site.`,
      link: itemLink(item.id),
      workItemId: item.id,
      key: `superseded:${revId}`,
    });
  }
  await tx.update(revisions).set({ status: "current", issuedAt: now }).where(eq(revisions.id, revId));
  await move(tx, actor, item, {
    action: "issue",
    to: "issued",
    ownerId: contractorId,
    revisionId: revId,
    reason: `${t.number}, ${purpose.toLowerCase()}`,
    set: { releasedRevisionId: revId, executionHold: false, progress: 0 },
  });
  return label;
}

export const acknowledgeTransmittal = (actor: Actor, id: string) =>
  db.transaction(async (tx) => {
    const [r] = await tx
      .update(transmittalRecipients)
      .set({ acknowledgedAt: new Date() })
      .where(
        and(
          eq(transmittalRecipients.transmittalId, id),
          eq(transmittalRecipients.userId, actor.userId),
          isNull(transmittalRecipients.acknowledgedAt),
          sql`exists (select 1 from transmittals t where t.id = ${id} and t.project_id = ${actor.projectId})`,
        ),
      )
      .returning();
    if (!r) throw conflict("This transmittal is already acknowledged or was not sent to you.");
    const items = await tx.select().from(transmittalItems).where(eq(transmittalItems.transmittalId, id));
    const [t] = await tx.select().from(transmittals).where(eq(transmittals.id, id));
    for (const i of items)
      await audit(tx, actor, {
        action: "acknowledge_issue",
        resource: "transmittal",
        resourceId: id,
        workItemId: i.workItemId,
        revisionId: i.revisionId,
        dwellSeconds: Math.round((Date.now() - t!.issuedAt.getTime()) / 1000),
      });
    await notify(tx, {
      projectId: actor.projectId,
      to: [t!.issuedById],
      group: "acknowledgement",
      type: "issue_acknowledged",
      title: `${actor.name} acknowledged ${t!.number}`,
      link: `/transmittals/${id}`,
      key: `track:${id}:${actor.userId}`,
    });
  });

/** SQL condition: transmittals this person may open. */
export function visibleTransmittals(a: Actor) {
  const base = and(eq(transmittals.projectId, a.projectId), eq(transmittals.orgId, a.orgId));
  if (seesWholeProject(a.role)) return base;
  if (a.role === "contractor")
    return and(
      base,
      sql`exists (select 1 from transmittal_recipients tr where tr.transmittal_id = ${transmittals.id} and tr.user_id = ${a.userId})`,
    );
  return and(
    base,
    sql`exists (select 1 from transmittal_items ti join work_items w on w.id = ti.work_item_id
      where ti.transmittal_id = ${transmittals.id} and w.discipline = ${ownDiscipline(a.role)})`,
  );
}

export async function listTransmittals(a: Actor, page = 1, size = 25) {
  const where = visibleTransmittals(a);
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: transmittals.id,
        number: transmittals.number,
        purpose: transmittals.purpose,
        issuedAt: transmittals.issuedAt,
        issuedBy: users.name,
        drawings: sql<number>`(select count(*)::int from transmittal_items ti where ti.transmittal_id = ${transmittals.id})`,
        recipients: sql<number>`(select count(*)::int from transmittal_recipients tr where tr.transmittal_id = ${transmittals.id})`,
        acknowledged: sql<number>`(select count(*)::int from transmittal_recipients tr where tr.transmittal_id = ${transmittals.id} and tr.acknowledged_at is not null)`,
        myAckPending: sql<boolean>`exists (select 1 from transmittal_recipients tr where tr.transmittal_id = ${transmittals.id} and tr.user_id = ${a.userId} and tr.acknowledged_at is null)`,
      })
      .from(transmittals)
      .innerJoin(users, eq(users.id, transmittals.issuedById))
      .where(where)
      .orderBy(desc(transmittals.issuedAt))
      .limit(size)
      .offset((page - 1) * size),
    db.select({ n: sql<number>`count(*)::int` }).from(transmittals).where(where),
  ]);
  return { rows, total: total!.n };
}

export async function getTransmittal(a: Actor, id: string) {
  const [t] = await db
    .select({ t: transmittals, issuedBy: users.name })
    .from(transmittals)
    .innerJoin(users, eq(users.id, transmittals.issuedById))
    .where(and(eq(transmittals.id, id), visibleTransmittals(a)));
  if (!t) throw notFound("This transmittal");
  const discipline = ownDiscipline(a.role);
  const [items, recipients] = await Promise.all([
    db
      .select({
        workItemId: workItems.id,
        drawingNumber: workItems.drawingNumber,
        code: workItems.code,
        title: workItems.title,
        revisionId: revisions.id,
        number: revisions.number,
        sha256: revisions.sha256,
        status: revisions.status,
        executionHold: workItems.executionHold,
      })
      .from(transmittalItems)
      .innerJoin(workItems, eq(workItems.id, transmittalItems.workItemId))
      .innerJoin(revisions, eq(revisions.id, transmittalItems.revisionId))
      .where(and(eq(transmittalItems.transmittalId, id), discipline ? eq(workItems.discipline, discipline) : undefined))
      .orderBy(workItems.drawingNumber),
    db
      .select({ userId: users.id, name: users.name, acknowledgedAt: transmittalRecipients.acknowledgedAt })
      .from(transmittalRecipients)
      .innerJoin(users, eq(users.id, transmittalRecipients.userId))
      .where(eq(transmittalRecipients.transmittalId, id))
      .orderBy(users.name),
  ]);
  return { ...t.t, issuedBy: t.issuedBy, items, recipients };
}

// --- Reopening a final drawing: request, decision, new draft revision ---

export const revisionRequestInput = z.object({
  reason: z.string().trim().min(5, "Explain why a new revision is needed").max(2000),
});
export async function requestRevision(tx: Tx, actor: Actor, itemId: string, reason: string, rfiId: string | null = null) {
  const item = await lockItem(tx, actor, itemId);
  if (!APPROVED_OR_LATER.includes(item.status))
    throw conflict("A new revision can be requested only after approval. This drawing is already being worked on.");
  const revisionId = item.releasedRevisionId ?? (await latestRevision(tx, itemId))?.id;
  if (!revisionId) throw conflict("This item has no drawing to revise.");
  const [req] = await tx
    .insert(revisionRequests)
    .values({ projectId: item.projectId, workItemId: itemId, revisionId, rfiId, reason, requestedById: actor.userId })
    .returning();
  await audit(tx, actor, {
    action: "request_revision",
    resource: "revision_request",
    resourceId: req!.id,
    workItemId: itemId,
    revisionId,
    reason,
  });
  await notify(tx, {
    projectId: item.projectId,
    to: (await membersByRole(tx, item.projectId, "pm", "architect")).filter((u) => u !== actor.userId),
    group: "rfi",
    type: "revision_requested",
    title: `${itemLabel(item)}: new revision requested`,
    body: reason,
    link: itemLink(itemId),
    workItemId: itemId,
    key: `revreq:${req!.id}`,
  });
  return req!;
}

export const decisionInput = z.object({
  authorise: z.boolean(),
  note: z.string().trim().max(2000).default(""),
  holdExecution: z.boolean().default(false),
  dueDate: z.iso.date().optional(),
  assigneeId: z.uuid().optional(),
});
export const decideRevision = (actor: Actor, requestId: string, input: z.infer<typeof decisionInput>) =>
  db.transaction(async (tx) => {
    if (actor.role !== "pm" && actor.role !== "architect")
      throw forbidden("Only the Project Manager or Architect can unlock a final drawing.");
    const [req] = await tx
      .select()
      .from(revisionRequests)
      .where(and(eq(revisionRequests.id, requestId), eq(revisionRequests.projectId, actor.projectId)))
      .for("update");
    if (!req) throw notFound("This revision request");
    if (req.status !== "pending") throw conflict("This request has already been decided.");
    const item = await lockItem(tx, actor, req.workItemId);
    const decided = { decidedById: actor.userId, decidedAt: new Date(), decisionNote: input.note };
    if (!input.authorise) {
      need(input.note, "Give a reason for declining.");
      await tx.update(revisionRequests).set({ status: "rejected", ...decided }).where(eq(revisionRequests.id, req.id));
      await audit(tx, actor, {
        action: "reject_revision",
        resource: "revision_request",
        resourceId: req.id,
        workItemId: item.id,
        revisionId: req.revisionId,
        reason: input.note,
      });
    } else {
      const assigneeId = input.assigneeId ?? item.assigneeId;
      if (!assigneeId) throw new AppError("Choose who should prepare the revision.");
      await assertMember(tx, item.projectId, assigneeId, ["architect", "structural", "mep"]);
      const number = (item.latestRevision ?? -1) + 1;
      const [draft] = await tx
        .insert(revisions)
        .values({ orgId: item.orgId, projectId: item.projectId, workItemId: item.id, number, notes: req.reason })
        .returning();
      await tx
        .update(revisionRequests)
        .set({ status: "authorised", newRevisionId: draft!.id, ...decided })
        .where(eq(revisionRequests.id, req.id));
      // The released revision stays current until its replacement is issued. A hold tells site not to build from it.
      await sendToAssignee(tx, actor, item, {
        assigneeId,
        action: "reopen",
        reason: req.reason,
        revisionId: draft!.id,
        set: {
          latestRevision: number,
          executionHold: input.holdExecution && !!item.releasedRevisionId,
          dueDate: input.dueDate ?? null,
          submittedAt: null,
          approvedAt: null,
          completedAt: null,
        },
      });
      if (input.holdExecution)
        await warnHolders(tx, item, true, `${req.reason} A corrected revision is being prepared.`, `hold:${draft!.id}`);
    }
    if (req.requestedById !== actor.userId)
      await notify(tx, {
        projectId: item.projectId,
        to: [req.requestedById],
        group: "rfi",
        type: "revision_decided",
        title: `${itemLabel(item)}: new revision ${input.authorise ? "authorised" : "declined"}`,
        body: input.note || "A corrected revision is being prepared.",
        link: itemLink(item.id),
        workItemId: item.id,
        key: `revdec:${req.id}`,
      });
  });

async function warnHolders(tx: Tx, item: WorkItem, hold: boolean, body: string, key: string) {
  if (!item.releasedRevisionId) return;
  const holders = await tx
    .selectDistinct({ id: transmittalRecipients.userId })
    .from(transmittalItems)
    .innerJoin(transmittalRecipients, eq(transmittalRecipients.transmittalId, transmittalItems.transmittalId))
    .where(eq(transmittalItems.revisionId, item.releasedRevisionId));
  await notify(tx, {
    projectId: item.projectId,
    to: holders.map((h) => h.id),
    group: "approval",
    type: hold ? "execution_hold" : "execution_release",
    title: `${itemLabel(item)}: ${hold ? "stop, do not build from this drawing" : "hold lifted, you may continue"}`,
    body,
    link: itemLink(item.id),
    workItemId: item.id,
    key,
  });
}

export const holdInput = z.object({ hold: z.boolean(), reason: z.string().trim().min(3, "Give a reason").max(1000) });
/** PM or Architect can stop, or release, building from the controlled copy at any time. */
export const setExecutionHold = (actor: Actor, id: string, { hold, reason }: z.infer<typeof holdInput>) =>
  db.transaction(async (tx) => {
    if (actor.role !== "pm" && actor.role !== "architect") throw forbidden();
    const item = await lockItem(tx, actor, id);
    if (!item.releasedRevisionId) throw conflict("This drawing has not been issued to site.");
    if (item.executionHold === hold) return;
    await tx
      .update(workItems)
      .set({ executionHold: hold, version: sql`${workItems.version} + 1`, updatedAt: new Date() })
      .where(eq(workItems.id, id));
    await audit(tx, actor, {
      action: hold ? "execution_hold" : "execution_release",
      resource: "work_item",
      resourceId: id,
      workItemId: id,
      revisionId: item.releasedRevisionId,
      reason,
    });
    await warnHolders(tx, item, hold, reason, `holdset:${id}:${item.version}`);
  });
