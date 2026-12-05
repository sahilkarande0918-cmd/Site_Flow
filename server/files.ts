import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  files,
  type FileRow,
  handoffs,
  organisations,
  type Revision,
  revisions,
  rfis,
  transmittalItems,
  transmittalRecipients,
  type Tx,
  users,
  workItems,
} from "@/server/db";
import { audit } from "@/server/audit";
import type { Actor } from "@/server/auth/session";
import { env } from "@/server/env";
import { AppError, conflict, forbidden, notFound } from "@/server/errors";
import { controlledCopy } from "@/server/pdf/controlled";
import { revisionVisible, seesInternals, seesWholeProject, visibleItems } from "@/server/permissions";
import { sha256, storage } from "@/server/storage";
import { itemLabel, latestRevision, lockItem, move } from "@/server/workflow";
import { ALLOWED_EXT, extOf, MAX_FILE_BYTES, revLabel } from "@/lib/domain";
import { fmtDate } from "@/lib/time";

// --- Upload: ask for a signed URL, send the bytes straight to storage, then finalise ---

export const uploadInput = z.object({
  name: z.string().trim().min(1).max(200),
  size: z.number().int().positive(),
  kind: z.enum(["revision", "attachment", "rfi_photo", "site_photo"]),
  workItemId: z.uuid().optional(),
  rfiId: z.uuid().optional(),
});

/** Keeps the person's own filename readable while removing path parts and control characters. */
export const cleanName = (n: string) =>
  n
    .replace(/^.*[\\/]/, "")
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "")
    .replace(/^\.+/, "")
    .slice(0, 180) || "file";

export async function createUpload(actor: Actor, input: z.infer<typeof uploadInput>) {
  const name = cleanName(input.name);
  const ext = extOf(name);
  const type = ALLOWED_EXT[ext];
  if (!type) throw new AppError(`.${ext} files are not accepted. Use ${Object.keys(ALLOWED_EXT).join(", ")}.`);
  if (input.size > MAX_FILE_BYTES) throw new AppError("Files can be up to 100 MB.");
  if (input.kind.endsWith("photo") && !["png", "jpg", "jpeg"].includes(ext))
    throw new AppError("Photographs must be JPG or PNG.");
  await assertMayUpload(actor, input);
  const id = randomUUID();
  const storageKey = `${actor.orgId}/${actor.projectId}/${id}.${ext}`;
  await db.insert(files).values({
    id,
    orgId: actor.orgId,
    projectId: actor.projectId,
    workItemId: input.workItemId ?? null,
    rfiId: input.rfiId ?? null,
    kind: input.kind,
    name,
    ext,
    size: input.size,
    storageKey,
    uploadedById: actor.userId,
  });
  return { fileId: id, url: await storage.putUrl(storageKey, type.mime), mime: type.mime };
}

async function assertMayUpload(actor: Actor, i: z.infer<typeof uploadInput>) {
  if (i.kind === "rfi_photo") {
    if (!i.rfiId) return; // attached when the query is created
    const [r] = await db
      .select()
      .from(rfis)
      .where(and(eq(rfis.id, i.rfiId), eq(rfis.projectId, actor.projectId)));
    if (!r || !(seesWholeProject(actor.role) || [r.raisedById, r.assigneeId].includes(actor.userId)))
      throw notFound("This site query");
    return;
  }
  if (!i.workItemId) throw new AppError("Choose the drawing this file belongs to.");
  const [item] = await db
    .select()
    .from(workItems)
    .where(and(eq(workItems.id, i.workItemId), visibleItems(actor)));
  if (!item) throw notFound("This work item");
  if (i.kind === "site_photo") {
    if (actor.role !== "contractor" && actor.role !== "pm") throw forbidden("Site photographs are added by the contractor.");
  } else if (i.kind === "revision") {
    if (!mayRevise(actor, item)) throw forbidden("Only the responsible person can upload a revision.");
  } else if (!seesInternals(actor, item)) throw forbidden();
}

/** The responsible person, or the PM while onboarding existing drawings that have not been sent to anyone yet. */
const mayRevise = (a: Actor, i: { assigneeId: string | null; status: string }) =>
  i.status === "draft" ? a.role === "pm" : i.assigneeId === a.userId;

const MAGIC: Record<string, (b: Buffer) => boolean> = {
  pdf: (b) => b.subarray(0, 1024).includes("%PDF-"),
  png: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  dwg: (b) => b.subarray(0, 4).toString("latin1") === "AC10",
  dxf: (b) => b.subarray(0, 22).toString("latin1") === "AutoCAD Binary DXF\r\n\u001a\0" || /^\s*(0|999)\s*[\r\n]/.test(b.subarray(0, 64).toString("latin1")),
  ifc: (b) => b.subarray(0, 256).includes("ISO-10303-21"),
  rvt: (b) => b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])),
  xlsx: (b) => b.subarray(0, 4).equals(Buffer.from("PK\u0003\u0004", "latin1")),
  docx: (b) => b.subarray(0, 4).equals(Buffer.from("PK\u0003\u0004", "latin1")),
};
/** Content must match the extension. Nothing in an uploaded file is ever executed. */
export const contentMatches = (ext: string, b: Buffer) => MAGIC[ext]?.(b) ?? false;

/**
 * Malware scanning integration point. No scanner is connected, so files are recorded as "not_scanned".
 * Return "infected" to reject a file. docs/SECURITY.md explains what to connect before production.
 */
async function scan(bytes: Buffer): Promise<FileRow["scan"]> {
  void bytes;
  return "not_scanned";
}

/** Verifies what actually arrived in storage: size, type and checksum. Safe to call twice. */
export async function finaliseUpload(actor: Actor, fileId: string) {
  const f = await ownPending(actor, fileId);
  if (f.status === "ready") return describe(actor, f);
  const bytes = await storage.read(f.storageKey).catch(() => {
    throw new AppError("The upload did not finish. Please try again.", 409, "incomplete");
  });
  const result = await scan(bytes);
  const problem =
    bytes.length !== f.size
      ? "The upload was incomplete. Please try again."
      : !contentMatches(f.ext, bytes)
        ? `This does not look like a real .${f.ext} file. Export it again and retry.`
        : result === "infected"
          ? "This file was rejected by the malware scanner."
          : null;
  if (problem) {
    await db.update(files).set({ status: "rejected" }).where(eq(files.id, f.id));
    await storage.remove(f.storageKey);
    throw new AppError(problem, 422, "bad_file");
  }
  const [ready] = await db
    .update(files)
    .set({ status: "ready", sha256: sha256(bytes), scan: result })
    .where(eq(files.id, f.id))
    .returning();
  return describe(actor, ready!);
}
async function ownPending(actor: Actor, fileId: string) {
  const [f] = await db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.projectId, actor.projectId), eq(files.uploadedById, actor.userId)));
  if (!f || f.status === "rejected") throw notFound("This upload");
  return f;
}
/** Reports other files in the project with identical content, limited to items this person can see. */
async function describe(actor: Actor, f: FileRow) {
  const same = await db
    .select({
      workItemId: files.workItemId,
      drawingNumber: workItems.drawingNumber,
      code: workItems.code,
      number: revisions.number,
      name: files.name,
    })
    .from(files)
    .innerJoin(workItems, eq(workItems.id, files.workItemId))
    .innerJoin(revisions, eq(revisions.fileId, files.id))
    .where(and(eq(files.projectId, actor.projectId), eq(files.sha256, f.sha256!), ne(files.id, f.id), visibleItems(actor)))
    .limit(5);
  return {
    id: f.id,
    name: f.name,
    size: f.size,
    sha256: f.sha256!,
    duplicates: same.map((d) => ({
      workItemId: d.workItemId!,
      label: `${d.drawingNumber ?? d.code} ${revLabel(d.number)}`,
      name: d.name,
    })),
  };
}
export async function cancelUpload(actor: Actor, fileId: string) {
  const [f] = await db
    .update(files)
    .set({ status: "rejected" })
    .where(and(eq(files.id, fileId), eq(files.uploadedById, actor.userId), eq(files.status, "pending")))
    .returning();
  if (f) await storage.remove(f.storageKey);
}
/** Removes abandoned uploads. Called by the scheduler. */
export async function removeStaleUploads() {
  const old = await db
    .update(files)
    .set({ status: "rejected" })
    .where(and(eq(files.status, "pending"), lt(files.createdAt, new Date(Date.now() - 24 * 3_600_000))))
    .returning();
  for (const f of old) await storage.remove(f.storageKey).catch(() => {});
  return old.length;
}

// --- Revisions ---

export const revisionInput = z.object({
  fileId: z.uuid(),
  notes: z.string().trim().max(2000).default(""),
  version: z.number().int(),
  confirmDuplicate: z.boolean().default(false),
});
/**
 * Adds an uploaded file as the working draft. A submitted or approved revision is never touched: after a correction
 * request the next number is created; an unsubmitted draft can be replaced and the earlier file stays in history.
 */
export async function addRevision(actor: Actor, itemId: string, input: z.infer<typeof revisionInput>): Promise<Revision> {
  return db.transaction(async (tx) => {
    const item = await lockItem(tx, actor, itemId, input.version);
    if (!mayRevise(actor, item)) throw forbidden("Only the responsible person can upload a revision.");
    if (item.status === "awaiting_ack") throw conflict("Acknowledge the assignment first.");
    if (!["draft", "assigned", "in_progress", "changes_requested"].includes(item.status))
      throw conflict("A new revision cannot be uploaded at this stage.");
    const [f] = await tx
      .select()
      .from(files)
      .where(
        and(
          eq(files.id, input.fileId),
          eq(files.workItemId, itemId),
          eq(files.uploadedById, actor.userId),
          eq(files.kind, "revision"),
          eq(files.status, "ready"),
        ),
      );
    if (!f) throw notFound("The uploaded file");
    const same = await tx
      .select({ itemId: revisions.workItemId, number: revisions.number, dn: workItems.drawingNumber, code: workItems.code })
      .from(revisions)
      .innerJoin(workItems, eq(workItems.id, revisions.workItemId))
      .where(and(eq(revisions.projectId, item.projectId), eq(revisions.sha256, f.sha256!)));
    const here = same.find((s) => s.itemId === itemId);
    if (here) throw conflict(`This file is identical to ${revLabel(here.number)}. Upload the corrected drawing.`);
    if (same[0] && !input.confirmDuplicate) {
      const s = same[0];
      const [seen] = await tx
        .select({ id: workItems.id })
        .from(workItems)
        .where(and(eq(workItems.id, s.itemId), visibleItems(actor)));
      throw new AppError(
        `The same file is already attached to ${seen ? `${s.dn ?? s.code} ${revLabel(s.number)}` : "another drawing"}. Confirm if this is intended.`,
        409,
        "duplicate_file",
      );
    }
    const latest = await latestRevision(tx, itemId);
    const values = {
      fileId: f.id,
      sha256: f.sha256,
      notes: input.notes,
      uploadedById: actor.userId,
      uploadedAt: new Date(),
    };
    let rev: Revision;
    if (latest?.status === "draft")
      [rev] = (await tx
        .update(revisions)
        .set({ ...values, notes: input.notes || latest.notes })
        .where(eq(revisions.id, latest.id))
        .returning()) as [Revision];
    else
      [rev] = (await tx
        .insert(revisions)
        .values({ ...values, orgId: item.orgId, projectId: item.projectId, workItemId: itemId, number: (latest?.number ?? -1) + 1 })
        .returning()) as [Revision];
    // Uploading means work has started; a correction stays "changes requested" until it is resubmitted.
    await move(tx, actor, item, {
      action: "upload_revision",
      to: item.status === "assigned" ? "in_progress" : item.status,
      reason: input.notes,
      revisionId: rev.id,
      set: { latestRevision: rev.number },
    });
    return rev;
  });
}

// --- Access ---

export async function revisionGrants(actor: Actor, workItemId: string) {
  const [shared, sent] = await Promise.all([
    db
      .select({ id: handoffs.revisionId })
      .from(handoffs)
      .where(and(eq(handoffs.workItemId, workItemId), eq(handoffs.toId, actor.userId), eq(handoffs.kind, "reference"), isNull(handoffs.cancelledAt))),
    db
      .select({ id: transmittalItems.revisionId })
      .from(transmittalItems)
      .innerJoin(transmittalRecipients, eq(transmittalRecipients.transmittalId, transmittalItems.transmittalId))
      .where(and(eq(transmittalItems.workItemId, workItemId), eq(transmittalRecipients.userId, actor.userId))),
  ]);
  return { shared: new Set(shared.flatMap((s) => s.id ?? [])), transmitted: new Set(sent.map((s) => s.id)) };
}

async function accessibleFile(actor: Actor, fileId: string): Promise<{ file: FileRow; revision: Revision | null }> {
  const [f] = await db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.projectId, actor.projectId), eq(files.orgId, actor.orgId), eq(files.status, "ready")));
  if (!f) throw notFound("This file");
  if (f.kind === "rfi_photo") {
    const [r] = f.rfiId ? await db.select().from(rfis).where(eq(rfis.id, f.rfiId)) : [];
    const mine = f.uploadedById === actor.userId || (r && [r.raisedById, r.assigneeId].includes(actor.userId));
    if (!mine && !(r && seesWholeProject(actor.role))) throw notFound("This file");
    return { file: f, revision: null };
  }
  const [item] = await db
    .select()
    .from(workItems)
    .where(and(eq(workItems.id, f.workItemId!), visibleItems(actor)));
  if (!item) throw notFound("This file");
  const [rev] = await db
    .select()
    .from(revisions)
    .where(and(eq(revisions.workItemId, item.id), f.kind === "controlled" ? eq(revisions.controlledFileId, f.id) : eq(revisions.fileId, f.id)));
  const ok = rev
    ? revisionVisible(actor, item, rev, await revisionGrants(actor, item.id)) &&
      // On site only the stamped copy is used, unless the format cannot carry a stamp.
      (actor.role !== "contractor" || f.kind === "controlled" || !ALLOWED_EXT[f.ext]!.preview || !rev.controlledFileId)
    : f.kind === "site_photo"
      ? seesInternals(actor, item) || f.uploadedById === actor.userId
      : seesInternals(actor, item);
  if (!ok) throw notFound("This file");
  return { file: f, revision: rev ?? null };
}

/** Checks access, records downloads, and returns a link that works for five minutes. */
export async function fileUrl(actor: Actor, fileId: string, inline: boolean): Promise<string> {
  const { file, revision } = await accessibleFile(actor, fileId);
  if (!inline)
    await db.transaction((tx) =>
      audit(tx, actor, {
        action: "download",
        resource: "file",
        resourceId: file.id,
        workItemId: file.workItemId,
        revisionId: revision?.id,
        after: { name: file.name },
      }),
    );
  const t = ALLOWED_EXT[file.ext]!;
  return storage.getUrl(file.storageKey, { name: file.name, mime: t.mime, inline: inline && t.preview });
}

// --- Controlled copy ---

/** Returns the stamped copy of a locked revision, creating it on first use. Null when the format cannot be stamped. */
export async function ensureControlledCopy(revisionId: string): Promise<string | null> {
  const [row] = await db
    .select({ rev: revisions, file: files, item: workItems, approver: users.name, demo: organisations.isDemo })
    .from(revisions)
    .innerJoin(files, eq(files.id, revisions.fileId))
    .innerJoin(workItems, eq(workItems.id, revisions.workItemId))
    .innerJoin(organisations, eq(organisations.id, revisions.orgId))
    .leftJoin(users, eq(users.id, revisions.approvedById))
    .where(eq(revisions.id, revisionId));
  if (!row?.rev.lockedAt) return null;
  if (row.rev.controlledFileId) return row.rev.controlledFileId;
  if (!["pdf", "png", "jpg", "jpeg"].includes(row.file.ext)) return null;
  const { rev, file, item } = row;
  let bytes: Uint8Array;
  try {
    bytes = await controlledCopy(await storage.read(file.storageKey), file.ext, {
      drawingNumber: itemLabel(item),
      title: item.title,
      revision: revLabel(rev.number),
      approvedOn: fmtDate(rev.approvedAt),
      approvedBy: row.approver ?? "authorised approver",
      verifyUrl: `${env.APP_URL}/verify/${rev.verifyToken}`,
      demo: row.demo,
    });
  } catch (e) {
    console.error(`Controlled copy failed for revision ${rev.id}`, e); // e.g. a password-protected PDF
    return null;
  }
  const id = randomUUID();
  const storageKey = `${rev.orgId}/${rev.projectId}/${id}.pdf`;
  await storage.write(storageKey, bytes, "application/pdf");
  return db.transaction(async (tx) => {
    const [now] = await tx.select({ c: revisions.controlledFileId }).from(revisions).where(eq(revisions.id, rev.id)).for("update");
    if (now?.c) return now.c; // another request created it first
    await tx.insert(files).values({
      id,
      orgId: rev.orgId,
      projectId: rev.projectId,
      workItemId: item.id,
      kind: "controlled",
      name: `${itemLabel(item)}-${revLabel(rev.number)}-CONTROLLED.pdf`,
      ext: "pdf",
      size: bytes.length,
      sha256: sha256(bytes),
      storageKey,
      status: "ready",
    });
    await tx.update(revisions).set({ controlledFileId: id }).where(eq(revisions.id, rev.id));
    return id;
  });
}

/** Attaches photographs uploaded before their query existed. */
export async function attachRfiPhotos(tx: Tx, actor: Actor, rfiId: string, ids: string[]) {
  if (!ids.length) return;
  const rows = await tx
    .update(files)
    .set({ rfiId })
    .where(
      and(
        inArray(files.id, ids),
        eq(files.projectId, actor.projectId),
        eq(files.uploadedById, actor.userId),
        eq(files.kind, "rfi_photo"),
        eq(files.status, "ready"),
        sql`(${files.rfiId} is null or ${files.rfiId} = ${rfiId})`,
      ),
    )
    .returning({ id: files.id });
  if (rows.length !== new Set(ids).size) throw new AppError("One of the photographs did not upload. Remove it and try again.");
}

/** The file to open for a revision: the stamped copy once it is locked, the original for internal comparison. */
export async function revisionFileUrl(actor: Actor, revisionId: string, o: { original: boolean; inline: boolean }) {
  const [row] = await db
    .select({ rev: revisions, item: workItems })
    .from(revisions)
    .innerJoin(workItems, eq(workItems.id, revisions.workItemId))
    .where(and(eq(revisions.id, revisionId), visibleItems(actor)));
  if (!row?.rev.fileId || !revisionVisible(actor, row.item, row.rev, await revisionGrants(actor, row.item.id)))
    throw notFound("This revision");
  const stamped =
    row.rev.lockedAt && !(o.original && actor.role !== "contractor") ? await ensureControlledCopy(revisionId) : null;
  return fileUrl(actor, stamped ?? row.rev.fileId, o.inline);
}
