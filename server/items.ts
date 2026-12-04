import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { comments, db, dependencies, revisions, type Tx, type WorkItem, workItems, workPackages } from "@/server/db";
import { audit } from "@/server/audit";
import type { Actor } from "@/server/auth/session";
import { AppError, conflict, forbidden, notFound } from "@/server/errors";
import { notify } from "@/server/notify";
import { seesInternals, visibleItems } from "@/server/permissions";
import { nextNumber, numbered } from "@/server/transmittals";
import { assertMember, itemLabel, lockItem, sendToAssignee } from "@/server/workflow";
import { preparerRoles } from "@/server/workflow-rules";
import { DISCIPLINES, IN_REVIEW, PRIORITIES, SERVICES, TEMPLATE_KEYS, TEMPLATES } from "@/lib/domain";

// --- Creating work items ---

const services = Object.keys(SERVICES) as [keyof typeof SERVICES];
const text = (max: number) => z.string().trim().max(max).default("");
export const itemInput = z.object({
  template: z.enum(TEMPLATE_KEYS),
  title: z.string().trim().min(3, "Enter a title").max(200),
  drawingNumber: z.string().trim().max(80).optional(), // left empty = generated from the project's numbering format
  tower: text(40),
  floor: text(40),
  discipline: z.enum(DISCIPLINES),
  service: z.enum(services).nullish(),
  workPackageId: z.uuid().nullish(),
  drawingType: text(80),
  priority: z.enum(PRIORITIES).default("normal"),
  assigneeId: z.uuid().nullish(),
  reviewerId: z.uuid().nullish(),
  startDate: z.iso.date().nullish(),
  dueDate: z.iso.date().nullish(),
  dependsOn: z.array(z.uuid()).max(50).default([]),
  instructions: text(1000),
});
export type ItemInput = z.infer<typeof itemInput>;
export const createInput = itemInput.extend({
  send: z.boolean().default(true),
  /** Consultant packages that follow this drawing, worked on side by side or one after the other. */
  followOns: z.array(itemInput.omit({ dependsOn: true })).max(6).default([]),
  followMode: z.enum(["parallel", "sequential"]).default("parallel"),
});

export function makeDrawingNumber(format: string, projectCode: string, i: Pick<ItemInput, "tower" | "floor" | "discipline" | "service">, seq: number) {
  const part = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").toUpperCase() || "00";
  return format
    .replace("{PROJECT}", projectCode)
    .replace("{TOWER}", part(i.tower))
    .replace("{FLOOR}", part(i.floor))
    .replace("{DISC}", i.service ? `${i.discipline}-${i.service}` : i.discipline)
    .replace(/\{SEQ(\d)\}/, (_m, n) => String(seq).padStart(Number(n), "0"));
}

export const createItems = (actor: Actor, input: z.infer<typeof createInput>) =>
  db.transaction(async (tx) => {
    if (actor.role !== "pm") throw forbidden("Only the Project Manager can create work items.");
    const { followOns, followMode, send, ...main } = input;
    const first = await createOne(tx, actor, main, send);
    const all = [first];
    let upstream = first.id;
    for (const f of followOns) {
      const item = await createOne(tx, actor, { ...f, dependsOn: [upstream] }, send);
      if (followMode === "sequential") upstream = item.id;
      all.push(item);
    }
    return all.map((i) => ({ id: i.id, label: itemLabel(i) }));
  });

async function createOne(tx: Tx, actor: Actor, i: ItemInput, send: boolean): Promise<WorkItem> {
  const t = TEMPLATES[i.template];
  if (t.discipline && t.discipline !== i.discipline) throw new AppError(`"${t.name}" needs discipline ${t.discipline}.`);
  if (i.assigneeId) await assertMember(tx, actor.projectId, i.assigneeId, preparerRoles(i));
  if (i.reviewerId) await assertMember(tx, actor.projectId, i.reviewerId, ["architect", "structural", "mep"]);
  if (i.template === "independent_review" && i.assigneeId && i.assigneeId === i.reviewerId)
    throw new AppError("An independent review needs a reviewer other than the preparer.");
  if (i.workPackageId) {
    const [wp] = await tx
      .select({ id: workPackages.id })
      .from(workPackages)
      .where(and(eq(workPackages.id, i.workPackageId), eq(workPackages.projectId, actor.projectId)));
    if (!wp) throw notFound("The work package");
  }
  const seq = await nextNumber(tx, actor.projectId, "workItemSeq");
  const [item] = await tx
    .insert(workItems)
    .values({
      orgId: actor.orgId,
      projectId: actor.projectId,
      code: numbered("WI", seq),
      drawingNumber: t.hasDrawing
        ? i.drawingNumber || makeDrawingNumber(actor.settings.numberingFormat, actor.projectCode, i, seq)
        : null,
      title: i.title,
      tower: i.tower,
      floor: i.floor,
      discipline: i.discipline,
      service: i.service ?? null,
      workPackageId: i.workPackageId ?? null,
      drawingType: i.drawingType,
      template: i.template,
      priority: i.priority,
      assigneeId: i.assigneeId ?? null,
      reviewerId: i.reviewerId ?? null,
      ownerId: actor.userId,
      startDate: i.startDate ?? null,
      dueDate: i.dueDate ?? null,
      createdById: actor.userId,
    })
    .returning();
  await audit(tx, actor, {
    action: "create",
    resource: "work_item",
    resourceId: item!.id,
    workItemId: item!.id,
    toStatus: "draft",
    nextOwnerId: actor.userId,
    dueDate: i.dueDate,
    reason: i.instructions || null,
  });
  for (const d of new Set(i.dependsOn)) await addEdge(tx, actor, item!.id, d);
  return send && i.assigneeId
    ? sendToAssignee(tx, actor, item!, { assigneeId: i.assigneeId, action: "assign", reason: i.instructions })
    : item!;
}

export const editInput = itemInput
  .pick({ title: true, tower: true, floor: true, drawingType: true, priority: true, workPackageId: true, reviewerId: true })
  .partial()
  .extend({ version: z.number().int(), delayReason: z.string().trim().max(500).nullish() });
export const editItem = (actor: Actor, id: string, { version, ...input }: z.infer<typeof editInput>) =>
  db.transaction(async (tx) => {
    const item = await lockItem(tx, actor, id, version);
    const onlyDelay = Object.keys(input).every((k) => k === "delayReason");
    if (actor.role !== "pm" && !(onlyDelay && item.ownerId === actor.userId))
      throw forbidden("Only the Project Manager can edit these details.");
    if (input.title !== undefined && item.approvedAt && input.title !== item.title)
      throw conflict("The title of an approved drawing cannot change. Request a new revision instead.");
    if (input.reviewerId !== undefined && input.reviewerId !== item.reviewerId) {
      if (IN_REVIEW.includes(item.status)) throw conflict("The reviewer cannot change while a review is open.");
      if (input.reviewerId) await assertMember(tx, item.projectId, input.reviewerId, ["architect", "structural", "mep"]);
      if (item.template === "independent_review" && input.reviewerId === item.assigneeId)
        throw new AppError("An independent review needs a reviewer other than the preparer.");
    }
    if (input.workPackageId) {
      const [wp] = await tx
        .select({ id: workPackages.id })
        .from(workPackages)
        .where(and(eq(workPackages.id, input.workPackageId), eq(workPackages.projectId, item.projectId)));
      if (!wp) throw notFound("The work package");
    }
    const before = Object.fromEntries(Object.keys(input).map((k) => [k, item[k as keyof WorkItem]]));
    await tx
      .update(workItems)
      .set({ ...input, version: sql`${workItems.version} + 1`, updatedAt: new Date() })
      .where(eq(workItems.id, id));
    await audit(tx, actor, { action: "edit", resource: "work_item", resourceId: id, workItemId: id, before, after: input });
  });

// --- Dependencies: a directed graph that must never contain a loop ---

async function addEdge(tx: Tx, actor: Actor, itemId: string, dependsOnId: string) {
  if (itemId === dependsOnId) throw new AppError("An item cannot depend on itself.");
  // One writer at a time per project, so two people cannot each add half of a loop.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"deps:" + actor.projectId}, 0))`);
  const [up] = await tx
    .select({ id: workItems.id, dn: workItems.drawingNumber, code: workItems.code })
    .from(workItems)
    .where(and(eq(workItems.id, dependsOnId), visibleItems(actor)));
  if (!up) throw notFound("The drawing it depends on");
  const loop = await tx.execute(sql`
    with recursive upstream(id) as (
      select ${dependsOnId}::uuid
      union
      select d.depends_on_id from work_item_dependencies d join upstream u on d.work_item_id = u.id
    ) select 1 from upstream where id = ${itemId}::uuid`);
  if (loop.rows.length)
    throw conflict(`This would create a loop: ${itemLabel({ drawingNumber: up.dn, code: up.code })} already depends on this item.`);
  await tx
    .insert(dependencies)
    .values({ workItemId: itemId, dependsOnId, projectId: actor.projectId })
    .onConflictDoNothing();
}
export const addDependency = (actor: Actor, itemId: string, dependsOnId: string) =>
  db.transaction(async (tx) => {
    if (actor.role !== "pm" && actor.role !== "architect") throw forbidden();
    await lockItem(tx, actor, itemId);
    await addEdge(tx, actor, itemId, dependsOnId);
    await audit(tx, actor, { action: "add_dependency", resource: "work_item", resourceId: itemId, workItemId: itemId, after: { dependsOnId } });
  });
export const removeDependency = (actor: Actor, itemId: string, dependsOnId: string) =>
  db.transaction(async (tx) => {
    if (actor.role !== "pm" && actor.role !== "architect") throw forbidden();
    await lockItem(tx, actor, itemId);
    await tx.delete(dependencies).where(and(eq(dependencies.workItemId, itemId), eq(dependencies.dependsOnId, dependsOnId)));
    await audit(tx, actor, { action: "remove_dependency", resource: "work_item", resourceId: itemId, workItemId: itemId, before: { dependsOnId } });
  });

// --- Review comments and annotations, always tied to one exact revision ---

const unit = z.number().min(0).max(1);
export const commentInput = z.object({
  revisionId: z.uuid(),
  parentId: z.uuid().optional(),
  body: z.string().trim().min(1, "Write a comment").max(4000),
  page: z.number().int().min(1).max(2000).optional(),
  shape: z
    .discriminatedUnion("type", [
      z.object({ type: z.literal("pin"), x: unit, y: unit }),
      z.object({ type: z.literal("rect"), x: unit, y: unit, w: unit, h: unit }),
    ])
    .optional(),
});
async function internalItem(tx: Tx, actor: Actor, workItemId: string) {
  const [item] = await tx
    .select()
    .from(workItems)
    .where(and(eq(workItems.id, workItemId), visibleItems(actor)));
  if (!item || !seesInternals(actor, item)) throw notFound("This drawing");
  return item;
}
export const addComment = (actor: Actor, itemId: string, c: z.infer<typeof commentInput>) =>
  db.transaction(async (tx) => {
    const item = await internalItem(tx, actor, itemId);
    const [rev] = await tx
      .select()
      .from(revisions)
      .where(and(eq(revisions.id, c.revisionId), eq(revisions.workItemId, itemId)));
    if (!rev) throw notFound("This revision");
    if (rev.lockedAt) throw conflict("This revision is final. Raise a site query or request a new revision instead.");
    let parentAuthor: string | null = null;
    if (c.parentId) {
      const [p] = await tx
        .select()
        .from(comments)
        .where(and(eq(comments.id, c.parentId), eq(comments.revisionId, c.revisionId), isNull(comments.parentId)));
      if (!p) throw notFound("The comment");
      parentAuthor = p.authorId;
    }
    const [row] = await tx
      .insert(comments)
      .values({ ...c, projectId: item.projectId, workItemId: itemId, authorId: actor.userId })
      .returning();
    await audit(tx, actor, { action: "comment", resource: "comment", resourceId: row!.id, workItemId: itemId, revisionId: rev.id });
    // Reviewer comments are bundled into the correction request. Replies go to the person being answered.
    if (parentAuthor && parentAuthor !== actor.userId)
      await notify(tx, {
        projectId: item.projectId,
        to: [parentAuthor],
        group: "review",
        type: "comment_reply",
        title: `${actor.name} replied on ${itemLabel(item)}`,
        body: c.body.slice(0, 200),
        link: `/drawings/${itemId}/review`,
        workItemId: itemId,
        key: `reply:${row!.id}`,
      });
    return { id: row!.id };
  });
export const resolveComment = (actor: Actor, commentId: string, resolved: boolean) =>
  db.transaction(async (tx) => {
    const [c] = await tx
      .select()
      .from(comments)
      .where(and(eq(comments.id, commentId), eq(comments.projectId, actor.projectId), isNull(comments.rfiId)));
    if (!c?.workItemId) throw notFound("This comment");
    const item = await internalItem(tx, actor, c.workItemId);
    const may = c.authorId === actor.userId || actor.role === "architect" || item.reviewerId === actor.userId;
    if (!may) throw forbidden("Only the reviewer who raised a comment can mark it resolved.");
    await tx
      .update(comments)
      .set(resolved ? { resolvedAt: new Date(), resolvedById: actor.userId } : { resolvedAt: null, resolvedById: null })
      .where(eq(comments.id, commentId));
    await audit(tx, actor, {
      action: resolved ? "resolve_comment" : "reopen_comment",
      resource: "comment",
      resourceId: commentId,
      workItemId: item.id,
      revisionId: c.revisionId,
    });
  });

/** Drawing numbers already used in the project, compared without regard to case. Used by the importer. */
export async function existingNumbers(tx: Pick<Tx, "select">, projectId: string, numbers: string[]) {
  if (!numbers.length) return new Set<string>();
  const rows = await tx
    .select({ dn: workItems.drawingNumber })
    .from(workItems)
    .where(and(eq(workItems.projectId, projectId), or(inArray(sql`lower(${workItems.drawingNumber})`, numbers.map((n) => n.toLowerCase())))));
  return new Set(rows.map((r) => r.dn!.toLowerCase()));
}
