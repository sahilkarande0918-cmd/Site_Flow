import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { comments, db, files, revisionRequests, revisions, type Rfi, rfis, type Tx, users, workItems } from "@/server/db";
import { audit } from "@/server/audit";
import type { Actor } from "@/server/auth/session";
import { AppError, conflict, forbidden, notFound } from "@/server/errors";
import { attachRfiPhotos } from "@/server/files";
import { membersByRole, notify } from "@/server/notify";
import { ownDiscipline, seesWholeProject, visibleItems } from "@/server/permissions";
import { nextNumber, numbered, requestRevision } from "@/server/transmittals";
import { assertMember, itemLabel, need } from "@/server/workflow";
import { DISCIPLINE_ROLE, PRIORITIES, RFI_LABEL, type RfiStatus } from "@/lib/domain";
import { addDays, fmtDate, nextWorkingDay, todayIn } from "@/lib/time";

export function visibleRfis(a: Actor) {
  const base = and(eq(rfis.projectId, a.projectId), eq(rfis.orgId, a.orgId));
  if (seesWholeProject(a.role)) return base;
  if (a.role === "contractor") return and(base, eq(rfis.raisedById, a.userId));
  return and(
    base,
    sql`(${rfis.assigneeId} = ${a.userId} or ${rfis.raisedById} = ${a.userId} or exists (
      select 1 from work_items w where w.id = ${rfis.workItemId} and w.discipline = ${ownDiscipline(a.role)}))`,
  );
}

export const rfiInput = z.object({
  subject: z.string().trim().min(3, "Give the query a short subject").max(160),
  description: z.string().trim().min(5, "Describe the problem").max(4000),
  workItemId: z.uuid().nullish(),
  location: z.string().trim().max(160).default(""),
  floor: z.string().trim().max(40).default(""),
  priority: z.enum(PRIORITIES).default("normal"),
  photoIds: z.array(z.uuid()).max(8).default([]),
  needsRevision: z.boolean().default(false),
});
/** Raises a query. When a drawing is named, the query goes straight to the consultant responsible for it. */
export const createRfi = (actor: Actor, i: z.infer<typeof rfiInput>) =>
  db.transaction(async (tx) => {
    let item: typeof workItems.$inferSelect | undefined;
    if (i.workItemId) {
      [item] = await tx
        .select()
        .from(workItems)
        .where(and(eq(workItems.id, i.workItemId), visibleItems(actor)));
      if (!item) throw notFound("The drawing");
    }
    const assignee = item ? (item.assigneeId ?? (await membersByRole(tx, actor.projectId, DISCIPLINE_ROLE[item.discipline]))[0]) : undefined;
    const s = actor.settings;
    const days = i.priority === "critical" ? 1 : i.priority === "high" ? 2 : 4;
    const [r] = await tx
      .insert(rfis)
      .values({
        orgId: actor.orgId,
        projectId: actor.projectId,
        number: numbered("RFI", await nextNumber(tx, actor.projectId, "rfiSeq")),
        workItemId: item?.id ?? null,
        revisionId: item?.releasedRevisionId ?? null,
        subject: i.subject,
        description: i.description,
        location: i.location,
        floor: i.floor || item?.floor || "",
        priority: i.priority,
        raisedById: actor.userId,
        assigneeId: assignee && assignee !== actor.userId ? assignee : null,
        status: assignee && assignee !== actor.userId ? "assigned" : "open",
        dueDate: nextWorkingDay(addDays(todayIn(actor.tz), days), s.workingDays, s.holidays),
        revisionRequired: i.needsRevision && !!item,
      })
      .returning();
    await attachRfiPhotos(tx, actor, r!.id, i.photoIds);
    await audit(tx, actor, {
      action: "raise_rfi",
      resource: "rfi",
      resourceId: r!.id,
      workItemId: item?.id,
      revisionId: item?.releasedRevisionId,
      after: { number: r!.number, subject: i.subject },
    });
    await notify(tx, {
      projectId: actor.projectId,
      to: [assignee, ...(await membersByRole(tx, actor.projectId, "pm"))].filter((u) => u !== actor.userId),
      group: "rfi",
      type: "rfi_raised",
      title: `${r!.number}: ${i.subject}`,
      body: `${item ? itemLabel(item) + ". " : ""}${i.description.slice(0, 240)}`,
      link: `/queries/${r!.id}`,
      workItemId: item?.id,
      key: `rfi:${r!.id}`,
    });
    if (i.needsRevision && item) await requestRevision(tx, actor, item.id, `${r!.number}: ${i.description}`.slice(0, 2000), r!.id);
    return { id: r!.id, number: r!.number };
  });

export const RFI_ACTIONS = ["assign", "investigate", "respond", "accept", "return", "close", "require_revision"] as const;
export type RfiAction = (typeof RFI_ACTIONS)[number];
export const rfiActionInput = z.object({
  action: z.enum(RFI_ACTIONS),
  version: z.number().int(),
  text: z.string().trim().max(4000).default(""),
  assigneeId: z.uuid().optional(),
  dueDate: z.iso.date().optional(),
});
const OPEN: RfiStatus[] = ["open", "assigned", "investigating"];

type RfiRule = { label: string; from: RfiStatus[]; who: (a: Actor, r: Rfi) => boolean; needsText?: string };
const manages = (a: Actor) => a.role === "pm" || a.role === "architect";
export const RFI_RULES: Record<RfiAction, RfiRule> = {
  assign: { label: "Assign", from: OPEN, who: manages },
  investigate: { label: "Start investigating", from: ["assigned"], who: (a, r) => r.assigneeId === a.userId },
  respond: {
    label: "Submit response",
    from: ["assigned", "investigating"],
    who: (a, r) => r.assigneeId === a.userId,
    needsText: "Write your response.",
  },
  accept: { label: "Accept resolution", from: ["responded"], who: (a, r) => r.raisedById === a.userId || a.role === "pm" },
  return: {
    label: "Not resolved, return",
    from: ["responded"],
    who: (a, r) => r.raisedById === a.userId || a.role === "pm",
    needsText: "Say what is still unresolved.",
  },
  close: { label: "Close", from: ["accepted"], who: (a, r) => r.raisedById === a.userId || a.role === "pm" },
  require_revision: {
    label: "Request a new drawing revision",
    from: ["open", "assigned", "investigating", "responded"],
    who: (a, r) => !!r.workItemId && !r.revisionRequired && (manages(a) || r.assigneeId === a.userId || r.raisedById === a.userId),
    needsText: "Explain what must change on the drawing.",
  },
};
export const rfiActions = (a: Actor, r: Rfi) =>
  RFI_ACTIONS.filter((k) => RFI_RULES[k].from.includes(r.status) && RFI_RULES[k].who(a, r)).map((k) => ({
    action: k,
    label: RFI_RULES[k].label,
    needsText: !!RFI_RULES[k].needsText,
  }));

export const actOnRfi = (actor: Actor, id: string, i: z.infer<typeof rfiActionInput>) =>
  db.transaction(async (tx) => {
    const r = await lockRfi(tx, actor, id);
    if (r.version !== i.version) throw conflict("Someone else has just updated this query. Refresh to see the latest state.");
    const rule = RFI_RULES[i.action];
    if (!rule.from.includes(r.status)) throw conflict(`Not possible while the query is "${RFI_LABEL[r.status]}".`);
    if (!rule.who(actor, r)) throw forbidden(`Only the responsible person can use "${rule.label}" on this query.`);
    if (rule.needsText) need(i.text, rule.needsText);
    const now = new Date();
    const set: Partial<typeof rfis.$inferInsert> = {};
    let tell: (string | null | undefined)[] = [];
    let title = "";
    switch (i.action) {
      case "assign": {
        const to = i.assigneeId;
        if (!to) throw new AppError("Choose who should answer.");
        await assertMember(tx, r.projectId, to, ["architect", "structural", "mep", "pm"]);
        Object.assign(set, { assigneeId: to, status: "assigned", dueDate: i.dueDate ?? r.dueDate });
        [tell, title] = [[to], `${r.number} is assigned to you`];
        break;
      }
      case "investigate":
        set.status = "investigating";
        [tell, title] = [[r.raisedById], `${r.number} is being investigated by ${actor.name}`];
        break;
      case "respond":
        Object.assign(set, { status: "responded", response: i.text, respondedAt: now });
        [tell, title] = [[r.raisedById, ...(await membersByRole(tx, r.projectId, "pm"))], `${r.number}: response received`];
        break;
      case "accept":
        Object.assign(set, { status: "accepted", resolution: i.text || r.response });
        [tell, title] = [[r.assigneeId], `${r.number}: resolution accepted`];
        break;
      case "return":
        set.status = "investigating";
        [tell, title] = [[r.assigneeId], `${r.number}: not yet resolved`];
        break;
      case "close":
        Object.assign(set, { status: "closed", closedAt: now });
        [tell, title] = [[r.assigneeId, r.raisedById], `${r.number} closed`];
        break;
      case "require_revision":
        set.revisionRequired = true;
        await requestRevision(tx, actor, r.workItemId!, `${r.number}: ${i.text}`.slice(0, 2000), r.id);
        break;
    }
    await tx
      .update(rfis)
      .set({ ...set, version: sql`${rfis.version} + 1` })
      .where(eq(rfis.id, id));
    // The conversation keeps every response and decision, including ones later replaced.
    if (i.text) await tx.insert(comments).values({ projectId: r.projectId, rfiId: id, authorId: actor.userId, body: i.text });
    await audit(tx, actor, {
      action: `rfi_${i.action}`,
      resource: "rfi",
      resourceId: id,
      workItemId: r.workItemId,
      revisionId: r.revisionId,
      before: { status: r.status, assigneeId: r.assigneeId },
      after: { status: set.status ?? r.status, assigneeId: set.assigneeId ?? r.assigneeId },
      reason: i.text || null,
    });
    if (title)
      await notify(tx, {
        projectId: r.projectId,
        to: tell.filter((u) => u !== actor.userId),
        group: "rfi",
        type: `rfi_${i.action}`,
        title,
        body: i.text || `${r.subject}${set.dueDate ? `. Due ${fmtDate(set.dueDate)}` : ""}`,
        link: `/queries/${id}`,
        workItemId: r.workItemId,
        key: `rfi:${id}:${r.version + 1}`,
      });
  });

async function lockRfi(tx: Tx, actor: Actor, id: string): Promise<Rfi> {
  const [r] = await tx
    .select()
    .from(rfis)
    .where(and(eq(rfis.id, id), visibleRfis(actor)))
    .for("update");
  if (!r) throw notFound("This site query");
  return r;
}

export const addRfiComment = (actor: Actor, id: string, body: string) =>
  db.transaction(async (tx) => {
    const r = await lockRfi(tx, actor, id);
    if (r.status === "closed") throw conflict("This query is closed.");
    const [c] = await tx.insert(comments).values({ projectId: r.projectId, rfiId: id, authorId: actor.userId, body }).returning();
    await audit(tx, actor, { action: "rfi_comment", resource: "rfi", resourceId: id, workItemId: r.workItemId });
    await notify(tx, {
      projectId: r.projectId,
      to: [r.raisedById, r.assigneeId].filter((u) => u !== actor.userId),
      group: "rfi",
      type: "rfi_comment",
      title: `${actor.name} wrote on ${r.number}`,
      body: body.slice(0, 200),
      link: `/queries/${id}`,
      workItemId: r.workItemId,
      key: `rfic:${c!.id}`,
    });
  });

export async function getRfi(a: Actor, id: string) {
  const raised = sql<string>`(select name from users u where u.id = ${rfis.raisedById})`;
  const assigned = sql<string | null>`(select name from users u where u.id = ${rfis.assigneeId})`;
  const [row] = await db
    .select({ r: rfis, raisedBy: raised, assignee: assigned, item: workItems, revision: revisions.number })
    .from(rfis)
    .leftJoin(workItems, eq(workItems.id, rfis.workItemId))
    .leftJoin(revisions, eq(revisions.id, rfis.revisionId))
    .where(and(eq(rfis.id, id), visibleRfis(a)));
  if (!row) throw notFound("This site query");
  const [thread, photos, requests] = await Promise.all([
    db
      .select({ id: comments.id, body: comments.body, author: users.name, authorId: users.id, createdAt: comments.createdAt })
      .from(comments)
      .innerJoin(users, eq(users.id, comments.authorId))
      .where(eq(comments.rfiId, id))
      .orderBy(comments.createdAt),
    db
      .select({ id: files.id, name: files.name })
      .from(files)
      .where(and(eq(files.rfiId, id), eq(files.status, "ready"))),
    db.select().from(revisionRequests).where(eq(revisionRequests.rfiId, id)).orderBy(desc(revisionRequests.createdAt)),
  ]);
  return {
    ...row.r,
    raisedBy: row.raisedBy,
    assignee: row.assignee,
    item: row.item && { id: row.item.id, label: itemLabel(row.item), title: row.item.title, revision: row.revision },
    thread,
    photos,
    request: requests[0] ?? null,
    actions: rfiActions(a, row.r),
  };
}
