import { and, desc, eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@/server/auth/session";
import { approvals, auditEvents, db, files, handoffs, jobs, notifications, revisionRequests, revisions, transmittalItems, transmittals, workItems } from "@/server/db";
import { ensureControlledCopy } from "@/server/files";
import { addComment, addDependency, createItems, createInput } from "@/server/items";
import { actOnRfi, createRfi, rfiInput } from "@/server/rfis";
import { storage } from "@/server/storage";
import { acknowledgeTransmittal, decideRevision, issueTransmittal } from "@/server/transmittals";
import { acknowledgeReference, shareReference, updateProgress } from "@/server/workflow";
import { act, item, makeWorld, uploadDrawing, type World } from "./helpers";

// Numbers in brackets refer to the mandatory test list in master_prompt.md section 37.
let w: World;
let arc: string;
let str: string;
let transmittalId: string;
let r0: string;
let approvedRev: string;

beforeAll(async () => {
  w = await makeWorld();
});
const rev = async (id: string) => (await db.select().from(revisions).where(eq(revisions.id, id)))[0]!;
const latest = async (id: string) => (await db.select().from(revisions).where(eq(revisions.workItemId, id)).orderBy(desc(revisions.number)).limit(1))[0]!;
const told = async (user: string, type: string, id: string) =>
  (await db.select().from(notifications).where(and(eq(notifications.userId, user), eq(notifications.type, type), eq(notifications.workItemId, id)))).length;

describe("drawing lifecycle across all five roles", () => {
  it("PM creates a work item with a follow-on structural package, Architect is notified (1, 2)", async () => {
    const out = await createItems(
      w.as.pm,
      createInput.parse({
        template: "architectural", title: "Clubhouse floor plan", tower: "CH", floor: "L00", discipline: "ARC", assigneeId: w.people.architect, dueDate: "2099-01-10",
        followOns: [{ template: "structural", title: "Clubhouse slab layout", tower: "CH", floor: "L00", discipline: "STR", assigneeId: w.people.structural }],
      }),
    );
    expect(out[0]!.label).toMatch(/^SKY-CH-L00-ARC-\d{4}$/);
    [arc, str] = [out[0]!.id, out[1]!.id];
    expect(await item(arc)).toMatchObject({ status: "awaiting_ack", ownerId: w.people.architect });
    expect(await told(w.people.architect, "assigned", arc)).toBe(1);
  });

  it("Architect acknowledges, uploads and shares; Structural receives and acknowledges the reference (3, 4, 5)", async () => {
    await expect(act(w.as.structural, arc, "acknowledge")).rejects.toThrow(); // not theirs
    await act(w.as.architect, arc, "acknowledge");
    const r = await uploadDrawing(w.as.architect, arc);
    expect((await item(arc)).status).toBe("in_progress");
    await shareReference(w.as.architect, arc, { revisionId: r.id, toIds: [w.people.structural], note: "" });
    const [h] = await db.select().from(handoffs).where(and(eq(handoffs.workItemId, arc), eq(handoffs.kind, "reference")));
    await expect(acknowledgeReference(w.as.mep, h!.id)).rejects.toThrow();
    await acknowledgeReference(w.as.structural, h!.id);
  });

  it("Structural submits R0, Architect comments and requests correction, Structural resubmits R1 (6, 7, 8)", async () => {
    await act(w.as.structural, str, "acknowledge");
    await expect(act(w.as.structural, str, "submit")).rejects.toThrow(/Upload a new revision/);
    r0 = (await uploadDrawing(w.as.structural, str, "First issue")).id;
    await act(w.as.structural, str, "submit");
    expect(await item(str)).toMatchObject({ status: "awaiting_review", ownerId: w.people.architect });
    await expect(uploadDrawing(w.as.structural, str)).rejects.toThrow(/cannot be uploaded at this stage/);
    await act(w.as.architect, str, "start_review");
    await addComment(w.as.architect, str, { revisionId: r0, body: "Beam depth conflicts with ceiling", page: 1, shape: { type: "pin", x: 0.4, y: 0.5 } });
    await act(w.as.architect, str, "request_changes");
    expect((await item(str)).status).toBe("changes_requested");
    await expect(act(w.as.structural, str, "submit")).rejects.toThrow(/Upload a new revision/);
    const r1 = await uploadDrawing(w.as.structural, str, "Beam reduced");
    expect(r1.number).toBe(1);
    expect((await rev(r0)).status).toBe("changes_requested"); // the reviewed revision is untouched
    await act(w.as.structural, str, "submit");
    expect((await item(str)).status).toBe("resubmitted");
  });

  it("only the Architect can approve; approval locks the revision for good (9, 10)", async () => {
    for (const who of [w.as.pm, w.as.structural, w.as.mep]) await expect(act(who, str, "approve")).rejects.toThrow();
    await act(w.as.architect, str, "approve", { reason: "Coordinated" });
    const r = await latest(str);
    approvedRev = r.id;
    expect(r).toMatchObject({ status: "approved", approvedById: w.people.architect });
    expect(r.lockedAt).not.toBeNull();
    expect((await item(str)).status).toBe("awaiting_issue");
    await expect(db.update(revisions).set({ fileId: (await rev(r0)).fileId }).where(eq(revisions.id, r.id))).rejects.toThrow();
    await expect(db.delete(revisions).where(eq(revisions.id, r.id))).rejects.toThrow();
    await expect(uploadDrawing(w.as.structural, str)).rejects.toThrow();
    await expect(addComment(w.as.architect, str, { revisionId: r.id, body: "late" })).rejects.toThrow(/final/);
  });

  it("creates a stamped controlled copy and keeps the original bytes", async () => {
    const before = await rev(approvedRev);
    const id = await ensureControlledCopy(approvedRev);
    expect(await ensureControlledCopy(approvedRev)).toBe(id); // once only
    const [f] = await db.select().from(files).where(eq(files.id, id!));
    const pdf = await PDFDocument.load(await storage.read(f!.storageKey));
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPage(0).getHeight()).toBeGreaterThan(842); // strip added below the sheet, not over it
    expect((await rev(approvedRev)).sha256).toBe(before.sha256);
  });

  it("issues to the Contractor, who acknowledges before starting (11, 12)", async () => {
    await expect(issueTransmittal(w.as.structural, { workItemIds: [str], recipientIds: [w.people.contractor], purpose: "For construction", notes: "" })).rejects.toThrow();
    await expect(issueTransmittal(w.as.pm, { workItemIds: [arc], recipientIds: [w.people.contractor], purpose: "For construction", notes: "" })).rejects.toThrow(/approved/);
    const t = await issueTransmittal(w.as.pm, { workItemIds: [str], recipientIds: [w.people.contractor], purpose: "For construction", notes: "" });
    transmittalId = t.id;
    expect((await rev(approvedRev)).status).toBe("current");
    expect(await item(str)).toMatchObject({ status: "issued", ownerId: w.people.contractor, releasedRevisionId: approvedRev });
    await expect(act(w.as.contractor, str, "start_execution")).rejects.toThrow(/Acknowledge/);
    await acknowledgeTransmittal(w.as.contractor, t.id);
    await expect(acknowledgeTransmittal(w.as.contractor, t.id)).rejects.toThrow();
    await act(w.as.contractor, str, "start_execution");
    await updateProgress(w.as.contractor, str, { progress: 40, note: "" });
    expect((await item(str)).progress).toBe(40);
  });

  it("an issued transmittal cannot be changed", async () => {
    await expect(db.insert(transmittalItems).values({ transmittalId, workItemId: str, revisionId: r0 })).rejects.toThrow();
    await expect(db.update(transmittals).set({ notes: "x" }).where(eq(transmittals.id, transmittalId))).rejects.toThrow();
  });

  it("Contractor raises a query that needs a revision, PM authorises it, the old revision stays current (13, 14, 15)", async () => {
    const snapshot = await rev(approvedRev);
    const q = await createRfi(w.as.contractor, rfiInput.parse({ subject: "Opening mismatch", description: "Shaft opening is 100 mm short", workItemId: str, needsRevision: true }));
    const [req] = await db.select().from(revisionRequests).where(eq(revisionRequests.rfiId, q.id));
    await expect(decideRevision(w.as.contractor, req!.id, { authorise: true, note: "", holdExecution: true })).rejects.toThrow();
    await decideRevision(w.as.pm, req!.id, { authorise: true, note: "Go ahead", holdExecution: true });
    expect(await item(str)).toMatchObject({ status: "awaiting_ack", executionHold: true, releasedRevisionId: approvedRev });
    expect((await latest(str)).number).toBe(2);
    expect(await rev(approvedRev)).toEqual(snapshot); // unchanged, still "current", not superseded by a draft
    await expect(decideRevision(w.as.pm, req!.id, { authorise: true, note: "", holdExecution: false })).rejects.toThrow(/already been decided/);
  });

  it("the new revision is approved and issued, only then is the old one superseded", async () => {
    await act(w.as.structural, str, "acknowledge");
    const r2 = await uploadDrawing(w.as.structural, str, "Opening enlarged");
    expect(r2.number).toBe(2);
    await act(w.as.structural, str, "submit");
    await act(w.as.architect, str, "approve");
    expect((await rev(approvedRev)).status).toBe("current");
    await issueTransmittal(w.as.pm, { workItemIds: [str], recipientIds: [w.people.contractor], purpose: "For construction", notes: "" });
    expect((await rev(approvedRev)).status).toBe("superseded");
    expect((await rev(r2.id)).status).toBe("current");
    expect(await item(str)).toMatchObject({ executionHold: false, releasedRevisionId: r2.id });
  });

  it("the site query runs through to closure", async () => {
    const q = await createRfi(w.as.contractor, rfiInput.parse({ subject: "Lap length", description: "Which lap length applies?", workItemId: str }));
    const go = async (a: typeof w.as.pm, action: Parameters<typeof actOnRfi>[2]["action"], text = "") => {
      const { rfis } = await import("@/server/db");
      const [r] = await db.select().from(rfis).where(eq(rfis.id, q.id));
      await actOnRfi(a, q.id, { action, version: r!.version, text });
    };
    await expect(go(w.as.contractor, "respond", "x")).rejects.toThrow();
    await go(w.as.structural, "investigate");
    await go(w.as.structural, "respond", "50 d");
    await go(w.as.contractor, "return", "For which bar?");
    await go(w.as.structural, "respond", "50 d for 16 mm bars");
    await go(w.as.contractor, "accept");
    await go(w.as.contractor, "close");
  });

  it("every transition is in the history with owners and dwell time, and history cannot be edited", async () => {
    const ev = await db.select().from(auditEvents).where(eq(auditEvents.workItemId, str)).orderBy(auditEvents.createdAt);
    expect(ev.map((e) => e.action)).toEqual(expect.arrayContaining(["create", "assign", "acknowledge", "upload_revision", "submit", "start_review", "request_changes", "approve", "issue", "acknowledge_issue", "start_execution", "progress", "request_revision", "reopen"]));
    const submit = ev.find((e) => e.action === "submit")!;
    expect(submit).toMatchObject({ fromStatus: "in_progress", toStatus: "awaiting_review", prevOwnerId: w.people.structural, nextOwnerId: w.people.architect });
    expect(submit.dwellSeconds).not.toBeNull();
    await expect(db.update(auditEvents).set({ reason: "x" }).where(eq(auditEvents.id, submit.id))).rejects.toThrow();
    await expect(db.delete(auditEvents).where(eq(auditEvents.id, submit.id))).rejects.toThrow();
  });
});

describe("guards", () => {
  it("rejects duplicate drawing numbers, whatever the letter case (16)", async () => {
    const base = { template: "architectural", title: "Copy", discipline: "ARC", tower: "T1", floor: "L01" } as const;
    await expect(createItems(w.as.pm, createInput.parse({ ...base, drawingNumber: "sky-t1-l01-arc-0001" }))).rejects.toThrow();
  });
  it("rejects circular dependencies, direct and indirect (18)", async () => {
    const find = async (dn: string) => (await db.select().from(workItems).where(and(eq(workItems.projectId, w.projectId), eq(workItems.drawingNumber, dn))))[0]!.id;
    const light = await find("SKY-T1-L02-MEP-EL-0042"); // depends on the slab, which depends on the plan
    const slab = await find("SKY-T1-L02-STR-0018");
    await expect(addDependency(w.as.pm, slab, light)).rejects.toThrow(/loop/);
    await expect(addDependency(w.as.pm, slab, slab)).rejects.toThrow();
  });
  it("concurrent approvals leave exactly one approval and one consistent state (32)", async () => {
    const [id] = (await createItems(w.as.pm, createInput.parse({ template: "mep", title: "Race test", discipline: "MEP", service: "EL", assigneeId: w.people.mep }))).map((i) => i.id);
    await act(w.as.mep, id!, "acknowledge");
    await uploadDrawing(w.as.mep, id!);
    await act(w.as.mep, id!, "submit");
    const { transition } = await import("@/server/workflow");
    const version = (await item(id!)).version;
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => transition(w.as.architect, id!, { action: "approve", version })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const r = await latest(id!);
    expect(await db.select().from(approvals).where(eq(approvals.revisionId, r.id))).toHaveLength(1);
    expect((await item(id!)).status).toBe("awaiting_issue");
  });
  it("a policy can add PM sign-off and a discipline approval, but never drop the Architect's", async () => {
    const strict: Actor = { ...w.as.architect, settings: { ...w.as.architect.settings, policies: { mep: { pmSignoff: true, extraApprovals: ["structural"] } } } };
    const also = (a: Actor): Actor => ({ ...a, settings: strict.settings });
    const [id] = (await createItems(w.as.pm, createInput.parse({ template: "mep", title: "Policy test", discipline: "MEP", service: "PL", assigneeId: w.people.mep }))).map((i) => i.id);
    await act(w.as.mep, id!, "acknowledge");
    await uploadDrawing(w.as.mep, id!);
    await act(w.as.mep, id!, "submit");
    await expect(act(also(w.as.structural), id!, "approve")).rejects.toThrow(); // Architect first
    await act(strict, id!, "approve");
    expect((await item(id!)).status).toBe("approved");
    expect((await latest(id!)).lockedAt).toBeNull();
    await act(also(w.as.structural), id!, "approve");
    expect((await item(id!)).status).toBe("final_locked");
    expect((await latest(id!)).lockedAt).not.toBeNull();
    await expect(issueTransmittal(w.as.pm, { workItemIds: [id!], recipientIds: [w.people.contractor], purpose: "For construction", notes: "" })).rejects.toThrow(/sign-off/);
    await act(also(w.as.pm), id!, "sign_off");
    expect((await item(id!)).status).toBe("awaiting_issue");
  });
  it("the waiting clock restarts when the Architect submits their own drawing for review", async () => {
    const [id] = (await createItems(w.as.pm, createInput.parse({ template: "architectural", title: "Own review", discipline: "ARC", assigneeId: w.people.architect }))).map((i) => i.id);
    await act(w.as.architect, id!, "acknowledge");
    await uploadDrawing(w.as.architect, id!);
    await db.update(workItems).set({ ownerSince: new Date(0) }).where(eq(workItems.id, id!));
    await act(w.as.architect, id!, "submit");
    const i = await item(id!);
    expect(i.ownerId).toBe(w.people.architect);
    expect(Date.now() - i.ownerSince.getTime()).toBeLessThan(60_000);
  });
  it("finished work leaves no pending reminder", async () => {
    const pending = await db.select().from(jobs).where(and(eq(jobs.workItemId, str), eq(jobs.status, "pending")));
    expect(pending.filter((j) => j.type !== "ref_ack")).toEqual([]);
  });
});
