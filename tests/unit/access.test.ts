import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { loadActor, readSession, signSession } from "@/server/auth/session";
import { db, files, projects, revisions, rfis, transmittals, workItems } from "@/server/db";
import { pickItems } from "@/server/dashboard";
import { deleteDemoWorkspace } from "@/server/demo/seed";
import { addRevision, cleanName, contentMatches, createUpload, ensureControlledCopy, fileUrl } from "@/server/files";
import { getItemDetail, revisionComments } from "@/server/item-detail";
import { createInput, createItems } from "@/server/items";
import { listRegister, registerQuery } from "@/server/register";
import { getRfi } from "@/server/rfis";
import { readTicket, storage } from "@/server/storage";
import { getTransmittal, listTransmittals } from "@/server/transmittals";
import { transition } from "@/server/workflow";
import { act, byNumber, item, makeWorld, PNG, uploadBytes, uploadDrawing, type World } from "./helpers";

let w: World;
let other: World;
beforeAll(async () => {
  w = await makeWorld();
  other = await makeWorld();
});
const all = (a: World["as"]["pm"], o = {}) => listRegister(a, registerQuery.parse({ size: 100, ...o }));

describe("contractor", () => {
  it("sees only drawings issued to them, never drafts, comments or internal history (25)", async () => {
    const { rows } = await all(w.as.contractor);
    expect(rows.length).toBeGreaterThan(5);
    const real = await db.select().from(workItems).where(inArray(workItems.id, rows.map((r) => r.id)));
    expect(real.every((i) => i.releasedRevisionId || i.template === "site_task")).toBe(true);
    expect(rows.every((r) => ["issued", "execution", "completed"].includes(r.status) || r.template === "site_task")).toBe(true);
    const draft = await byNumber(w, "SKY-T1-L02-STR-0018");
    await expect(getItemDetail(w.as.contractor, draft.id)).rejects.toThrow(/not found/);
    await expect(transition(w.as.contractor, draft.id, { action: "approve", version: draft.version })).rejects.toThrow(/not found/);

    const reissued = await byNumber(w, "SKY-T1-L01-ARC-0001"); // R0 superseded, R1 current
    const d = await getItemDetail(w.as.contractor, reissued.id);
    expect(d.revisions.map((r) => r.status)).toEqual(["current", "superseded"]); // both were issued to them, clearly marked
    expect(d.events.some((e) => ["submit", "request_changes", "start_review", "upload_revision"].includes(e.action))).toBe(false);
    expect(d.revisions.every((r) => r.notes === "" && r.approvals.length === 0)).toBe(true);
    expect(await revisionComments(w.as.contractor, reissued.id, d.revisions[0]!.id)).toEqual([]);
  });
  it("cannot open draft files and receives the stamped copy instead of the original", async () => {
    const i = await byNumber(w, "SKY-T1-L01-STR-0001").then((x) => x ?? null);
    const [site] = (await pickItems(w.as.contractor, { flag: "site" }, 1)).map((x) => x.id);
    const it_ = i?.releasedRevisionId ? i : await item(site!);
    const [rev] = await db.select().from(revisions).where(eq(revisions.id, it_.releasedRevisionId!));
    const controlled = await ensureControlledCopy(rev!.id);
    await expect(fileUrl(w.as.contractor, rev!.fileId!, true)).rejects.toThrow(/not found/);
    expect(await fileUrl(w.as.contractor, controlled!, true)).toContain("/api/storage/");
    const review = await byNumber(w, "SKY-T1-L03-STR-0011");
    const [draft] = await db.select().from(revisions).where(eq(revisions.workItemId, review.id));
    await expect(fileUrl(w.as.contractor, draft!.fileId!, true)).rejects.toThrow(/not found/);
    expect(await fileUrl(w.as.architect, draft!.fileId!, true)).toContain("/api/storage/");
  });
  it("cannot learn design states through filters", async () => {
    const base = (await all(w.as.contractor)).total;
    for (const flag of ["overdue", "blocked", "review", "corrections", "unacknowledged"]) expect((await all(w.as.contractor, { flag })).total, flag).toBe(base);
    expect((await all(w.as.contractor, { status: "changes_requested" })).total).toBe(0);
  });
  it("keeps seeing a drawing as issued while its next revision is prepared", async () => {
    const { requestRevision, decideRevision } = await import("@/server/transmittals");
    const [i] = await pickItems(w.as.contractor, { status: "execution" }, 1);
    const req = await db.transaction((tx) => requestRevision(tx, w.as.contractor, i!.id, "Opening is too small"));
    await decideRevision(w.as.pm, req.id, { authorise: true, note: "", holdExecution: true });
    const d = await getItemDetail(w.as.contractor, i!.id);
    expect(d).toMatchObject({ status: "issued", owner: null, executionHold: true, changeInProgress: true, actions: [] });
    expect(d.latestRevision).toBe(d.releasedRevision);
  });
});

describe("consultants", () => {
  it("MEP sees its own work and relevant references, but not unrelated files (26)", async () => {
    const { rows, total } = await all(w.as.mep);
    expect(total).toBeLessThan((await all(w.as.pm)).total);
    expect(rows.some((r) => r.discipline === "MEP")).toBe(true);
    // The structural sheet blocking MEP work is known to MEP, but its unshared draft is not readable.
    const slab = await byNumber(w, "SKY-T1-L03-STR-0011");
    const d = await getItemDetail(w.as.mep, slab.id);
    expect(d.internal).toBe(false);
    expect(d.revisions).toEqual([]);
    const [draft] = await db.select().from(revisions).where(eq(revisions.workItemId, slab.id));
    await expect(fileUrl(w.as.mep, draft!.fileId!, true)).rejects.toThrow(/not found/);
    // A beam reinforcement sheet has no link to MEP at all.
    const beam = (await db.select().from(workItems).where(and(eq(workItems.projectId, w.projectId), eq(workItems.drawingType, "Reinforcement"))))[0]!;
    await expect(getItemDetail(w.as.mep, beam.id)).rejects.toThrow(/not found/);
  });
  it("membership decides project access", async () => {
    const [rbp] = await db.select().from(projects).where(and(eq(projects.orgId, w.orgId), eq(projects.code, "RBP")));
    expect(await loadActor({ o: w.orgId, u: w.people.mep, p: rbp!.id })).toBeNull();
    const arch = (await loadActor({ o: w.orgId, u: w.people.architect, p: rbp!.id }))!;
    expect((await all(arch)).total).toBe(6);
    const main = await byNumber(w, "SKY-T1-L02-STR-0018");
    await expect(getItemDetail(arch, main.id)).rejects.toThrow(/not found/); // a project cannot read another
  });
  it("only the PM creates, only the preparer uploads", async () => {
    const body = createInput.parse({ template: "mep", title: "Not allowed", discipline: "MEP" });
    for (const r of ["architect", "structural", "mep", "contractor"] as const) await expect(createItems(w.as[r], body)).rejects.toThrow(/Project Manager/);
    const slab = await byNumber(w, "SKY-T1-L02-STR-0018");
    for (const r of ["pm", "architect"] as const) await expect(createUpload(w.as[r], { name: "a.pdf", size: 10, kind: "revision", workItemId: slab.id })).rejects.toThrow();
  });
});

describe("tenants (27, 35)", () => {
  it("nothing from another organisation can be read or changed, even with its ids", async () => {
    const foreign = await byNumber(other, "SKY-T1-L02-STR-0018");
    const mine = await byNumber(w, "SKY-T1-L02-STR-0018");
    expect(foreign.id).not.toBe(mine.id);
    await expect(getItemDetail(w.as.pm, foreign.id)).rejects.toThrow(/not found/);
    await expect(transition(w.as.pm, foreign.id, { action: "hold", reason: "x", version: foreign.version })).rejects.toThrow(/not found/);
    const [f] = await db.select().from(files).where(eq(files.orgId, other.orgId)).limit(1);
    await expect(fileUrl(w.as.pm, f!.id, true)).rejects.toThrow(/not found/);
    const [r] = await db.select().from(rfis).where(eq(rfis.orgId, other.orgId)).limit(1);
    await expect(getRfi(w.as.pm, r!.id)).rejects.toThrow(/not found/);
    const [t] = await db.select().from(transmittals).where(eq(transmittals.orgId, other.orgId)).limit(1);
    await expect(getTransmittal(w.as.pm, t!.id)).rejects.toThrow(/not found/);
    expect(await loadActor({ o: w.orgId, u: w.people.pm, p: other.projectId })).toBeNull();
    expect(await loadActor({ o: other.orgId, u: w.people.pm, p: other.projectId })).toBeNull();
  });
  it("the database itself refuses relationships across organisations", async () => {
    await expect(db.update(workItems).set({ orgId: other.orgId }).where(eq(workItems.projectId, w.projectId))).rejects.toThrow();
  });
  it("one visitor's actions and reset leave every other workspace alone", async () => {
    const before = JSON.stringify(await byNumber(w, "SKY-T1-L02-STR-0018"));
    await act(other.as.pm, (await byNumber(other, "SKY-T1-L02-STR-0018")).id, "hold", { reason: "Testing" });
    const third = await makeWorld();
    await deleteDemoWorkspace(third.orgId);
    expect((await db.select().from(workItems).where(eq(workItems.orgId, third.orgId))).length).toBe(0);
    expect(JSON.stringify(await byNumber(w, "SKY-T1-L02-STR-0018"))).toBe(before);
    expect((await all(other.as.pm)).total).toBe(150);
  });
  it("reset never touches a real organisation", async () => {
    const { organisations } = await import("@/server/db");
    const real = await makeWorld();
    await db.update(organisations).set({ isDemo: false }).where(eq(organisations.id, real.orgId));
    await deleteDemoWorkspace(real.orgId);
    expect((await db.select().from(workItems).where(eq(workItems.orgId, real.orgId))).length).toBe(156);
  });
});

describe("sessions", () => {
  it("accepts only its own signature", () => {
    const t = signSession({ o: "a", u: "b", p: "c" });
    expect(readSession(t)).toMatchObject({ o: "a", u: "b", p: "c" });
    const [, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ o: "a", u: "someone-else", p: "c", e: 9e9 })).toString("base64url");
    expect(readSession(`${forged}.${sig}`)).toBeNull();
    for (const bad of [undefined, "", "x", "x.y", t + "x"]) expect(readSession(bad)).toBeNull();
  });
  it("production refuses to sign without a real secret", async () => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SESSION_SECRET", "");
    const { sessionSecret } = await import("@/server/env");
    expect(() => sessionSecret()).toThrow(/SESSION_SECRET/);
    vi.unstubAllEnvs();
    vi.resetModules();
  });
});

describe("files", () => {
  it("checks content, name and type", async () => {
    expect(cleanName("..\\..\\etc\\pass<wd>.pdf")).toBe("passwd.pdf");
    expect(contentMatches("pdf", Buffer.from("<html>"))).toBe(false);
    expect(contentMatches("png", PNG)).toBe(true);
    const slab = await byNumber(w, "SKY-T1-L02-STR-0018");
    await expect(createUpload(w.as.structural, { name: "virus.exe", size: 5, kind: "revision", workItemId: slab.id })).rejects.toThrow(/not accepted/);
    await expect(createUpload(w.as.structural, { name: "big.pdf", size: 200 * 1024 * 1024, kind: "revision", workItemId: slab.id })).rejects.toThrow(/100 MB/);
    await expect(uploadBytes(w.as.structural, "revision", "fake.pdf", Buffer.from("not a pdf"), slab.id)).rejects.toThrow(/does not look like/);
    await expect(uploadBytes(w.as.structural, "revision", "photo.pdf", PNG, slab.id)).rejects.toThrow(/does not look like/);
  });
  it("detects duplicate files by checksum (17)", async () => {
    const slab = await byNumber(w, "SKY-T1-L02-STR-0018");
    const r = await uploadDrawing(w.as.structural, slab.id);
    const bytes = await storage.read((await db.select().from(files).where(eq(files.id, r.fileId!)))[0]!.storageKey);
    const again = await uploadBytes(w.as.structural, "revision", "again.pdf", bytes, slab.id);
    expect(again.duplicates.map((d) => d.label)).toEqual(["SKY-T1-L02-STR-0018 R0"]);
    const version = (await item(slab.id)).version;
    await expect(addRevision(w.as.structural, slab.id, { fileId: again.id, notes: "", version, confirmDuplicate: true })).rejects.toThrow(/identical to R0/);
    const beam = (await pickItems(w.as.structural, { owner: "me", status: "assigned" }, 1))[0]!;
    const copy = await uploadBytes(w.as.structural, "revision", "copy.pdf", bytes, beam.id);
    await expect(addRevision(w.as.structural, beam.id, { fileId: copy.id, notes: "", version: (await item(beam.id)).version, confirmDuplicate: false })).rejects.toThrow(/already attached to SKY-T1-L02-STR-0018/);
  });
  it("signed links expire and cannot be altered (33)", async () => {
    const url = await storage.getUrl("demo/SKY-T1-L01-ARC-0001-R00.pdf", { name: "a.pdf", mime: "application/pdf", inline: true, ttl: 60 });
    const token = url.split("/").pop()!;
    expect(readTicket(token, "get").k).toBe("demo/SKY-T1-L01-ARC-0001-R00.pdf");
    expect(() => readTicket(token, "put")).toThrow(/not valid/);
    expect(() => readTicket(token.replace(/^./, (c) => (c === "a" ? "b" : "a")), "get")).toThrow(/not valid/);
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
    expect(() => readTicket(token, "get")).toThrow(/expired/);
    vi.useRealTimers();
    await expect(storage.read("../../package.json")).rejects.toThrow();
  });
  it("guessing an unknown file id gives nothing", async () => {
    await expect(fileUrl(w.as.pm, randomUUID(), true)).rejects.toThrow(/not found/);
    expect((await listTransmittals(w.as.mep)).rows.every((t) => t.drawings > 0)).toBe(true);
  });
});
