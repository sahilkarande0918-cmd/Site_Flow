import ExcelJS from "exceljs";
import { and, eq, inArray, isNotNull, lt } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import { operations } from "@/server/analytics";
import { auditEvents, db, meetings, reportRuns, revisions, transmittals, workItems } from "@/server/db";
import { metrics } from "@/server/dashboard";
import { checkImport, commitImport, guessMapping, importTemplate, matchFiles, readRegister } from "@/server/importer";
import { riskScore, downstream } from "@/server/insights";
import { addRevision } from "@/server/files";
import { buildReport, exportRegisterFile, exportReport, minutesPdf, type ReportType, REPORTS, reportsFor, transmittalPdf } from "@/server/reports";
import { listMeetings } from "@/server/meetings";
import { listRegister, registerQuery } from "@/server/register";
import { globalSearch } from "@/server/search";
import { bulkUpdate } from "@/server/workflow";
import { DEFAULT_SETTINGS, OPEN_DESIGN, ROLES } from "@/lib/domain";
import { parseDate, parseFilename, parseRevision } from "@/lib/filename";
import { addDays, todayIn } from "@/lib/time";
import { byNumber, item, makeWorld, uploadBytes, type World } from "./helpers";
import { demoDrawing } from "@/server/demo/drawing";

let w: World;
beforeAll(async () => {
  w = await makeWorld();
});
const today = todayIn("Asia/Kolkata");

describe("figures match the database (23)", () => {
  it("dashboard and report values equal independent counts over raw rows", async () => {
    const rows = await db.select().from(workItems).where(eq(workItems.projectId, w.projectId));
    const m = await metrics(w.as.pm);
    const overdue = rows.filter((i) => i.dueDate && i.dueDate < today && OPEN_DESIGN.includes(i.status)).length;
    expect(m).toMatchObject({ items: 150, drawings: rows.filter((i) => i.drawingNumber).length, overdue, inReview: rows.filter((i) => ["awaiting_review", "under_review", "resubmitted"].includes(i.status)).length, approved: rows.filter((i) => i.approvedAt && i.drawingNumber).length });
    // Row flags and totals come from the same expression and must agree.
    const list = (await listRegister(w.as.pm, registerQuery.parse({ size: 100 }))).rows.concat((await listRegister(w.as.pm, registerQuery.parse({ size: 100, page: 2 }))).rows);
    expect(list).toHaveLength(150);
    expect(list.filter((x) => x.blocked).length).toBe(m.blocked);
    expect(m.blocked).toBeGreaterThan(10);
    expect(list.find((x) => x.label === "SKY-T1-L02-MEP-EL-0042")!.blocked).toBe(true);
    expect(list.filter((x) => x.overdue).length).toBe(overdue);
    expect((await listMeetings(w.as.pm)).map((x) => [x.actions, x.open])).toEqual([[0, 0], [3, 3], [2, 0]]);
    const r = await buildReport(w.as.pm, "overdue", {});
    expect(r.summary[0]).toEqual({ label: "Overdue", value: String(overdue) });
    expect(r.tables[0]!.rows).toHaveLength(overdue);
    const weekly = await buildReport(w.as.pm, "weekly", {});
    expect(weekly.summary.find((s) => s.label === "Overdue")!.value).toBe(String(overdue));
    const trs = await db.select().from(transmittals).where(eq(transmittals.projectId, w.projectId));
    const all = await buildReport(w.as.pm, "transmittals", { from: "2020-01-01", to: today });
    expect(all.summary[0]!.value).toBe(String(trs.length));
  });
  it("operational averages equal a hand calculation from the history", async () => {
    const from = new Date(Date.now() - 400 * 86_400_000);
    const ops = await operations(db, w.projectId, from, new Date());
    const ev = await db.select().from(auditEvents).where(eq(auditEvents.projectId, w.projectId));
    const acks = ev.filter((e) => (e.action === "acknowledge" && e.fromStatus === "awaiting_ack") || e.action === "acknowledge_issue").map((e) => e.dwellSeconds!);
    expect(ops.ackHours!).toBeCloseTo(acks.reduce((a, b) => a + b, 0) / acks.length / 3600, 4);
    expect(ops.corrections).toBe(ev.filter((e) => e.action === "request_changes").length);
    expect(ops.approvals).toBe(ev.filter((e) => e.action === "approve").length);
    const empty = await operations(db, w.projectId, new Date("2001-01-01"), new Date("2001-02-01"));
    expect(empty).toMatchObject({ ackHours: null, reviewHours: null, approvalDays: null, approvals: 0 }); // no invented values
  });
  it("every report builds for every permitted role in every format", async () => {
    for (const role of ROLES)
      for (const r of reportsFor(role))
        for (const f of ["pdf", "xlsx", "csv"] as const) {
          const out = await exportReport(w.as[role], r.type, f, {});
          expect(out.body.length, `${role} ${r.type} ${f}`).toBeGreaterThan(50);
          if (f === "pdf") expect((await PDFDocument.load(out.body)).getPageCount()).toBeGreaterThan(0);
        }
    expect(Object.keys(REPORTS)).toHaveLength(12);
    expect((await db.select().from(reportRuns).where(eq(reportRuns.projectId, w.projectId))).length).toBeGreaterThan(50);
  });
  it("roles cannot run reports that are not theirs, and scope follows visibility", async () => {
    for (const t of ["weekly", "workload", "waiting"] as ReportType[]) await expect(buildReport(w.as.contractor, t, {})).rejects.toThrow(/not available/);
    await expect(buildReport(w.as.pm, "constructor", {})).rejects.toThrow(/not found/);
    const mep = await buildReport(w.as.mep, "revisions", {});
    const open = await db.select({ dn: workItems.drawingNumber }).from(revisions).innerJoin(workItems, eq(workItems.id, revisions.workItemId)).where(and(eq(workItems.projectId, w.projectId), eq(workItems.discipline, "STR"), eq(revisions.status, "under_review")));
    expect(mep.tables[0]!.rows.some((r) => open.some((o) => o.dn === r[0]))).toBe(false);
    const site = await exportRegisterFile(w.as.contractor, registerQuery.parse({}), "csv");
    expect(new TextDecoder().decode(site.body)).not.toContain("Vikram");
  });
  it("Excel exports hold the same rows, and CSV cannot start a formula", async () => {
    const x = await exportReport(w.as.pm, "overdue", "xlsx", {});
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body as unknown as ArrayBuffer);
    expect(wb.worksheets[1]!.rowCount - 1).toBe((await buildReport(w.as.pm, "overdue", {})).tables[0]!.rows.length);
    await db.update(workItems).set({ title: "=HYPERLINK(1)" }).where(eq(workItems.id, (await byNumber(w, "SKY-T1-L02-STR-0018")).id));
    expect(new TextDecoder().decode((await exportReport(w.as.pm, "overdue", "csv", {})).body)).toContain("\"'=HYPERLINK(1)\"");
  });
  it("prints transmittals and minutes", async () => {
    const [t] = await db.select().from(transmittals).where(eq(transmittals.projectId, w.projectId)).limit(1);
    expect((await PDFDocument.load((await transmittalPdf(w.as.contractor, t!.id)).body)).getPageCount()).toBe(1);
    const [m] = await db.select().from(meetings).where(and(eq(meetings.projectId, w.projectId), eq(meetings.status, "completed"))).limit(1);
    expect((await PDFDocument.load((await minutesPdf(w.as.pm, m!.id)).body)).getPageCount()).toBeGreaterThan(0);
    await expect(minutesPdf(w.as.contractor, m!.id)).rejects.toThrow();
  });
});

describe("bulk import (24)", () => {
  const sheet = async (rows: unknown[][]) => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Reg").addRows(rows);
    return Buffer.from(await wb.xlsx.writeBuffer());
  };
  it("finds the header below a title block, maps columns and reports row errors", async () => {
    const file = await sheet([
      ["SKYLINE DEVELOPERS"],
      ["Master drawing list", "", "", "Updated 01/12/2026"],
      ["Sr No", "Drg No.", "Description", "Trade", "Rev.", "Responsible", "Target Date"],
      [1, "OLD/STR/101", "Roof slab layout", "Structural", "R2", "Vikram Patil", new Date("2027-01-15")],
      [2, "OLD/STR/101", "Duplicate row", "Structural", "", "", ""],
      [3, "sky-t1-l01-arc-0001", "Already in project", "Architecture", "", "", ""],
      [4, "OLD/EL/102", "Roof lighting", "Electrical", "Z9", "Rohan", "31/02/2027"],
      [5, "", "No number", "Structural", "", "", ""],
      [6, "OLD/EL/103", "Terrace lighting", "Electrical", "1", "Someone Else", "15/01/2027"],
      [7, "OLD/AR/104", "Roof plan", "", "", "", ""],
      [8, "SKY-T3-L09-STR-0900", "Read from the number", "", "", "Ananya", ""],
    ]);
    const r = await readRegister("register.xlsx", file);
    expect(r.headers.slice(1, 4)).toEqual(["Drg No.", "Description", "Trade"]);
    expect(r.mapping).toMatchObject({ drawingNumber: 1, title: 2, discipline: 3, revision: 4, assignee: 5, dueDate: 6 });
    const input = { filename: "register.xlsx", rows: r.rows, mapping: r.mapping };
    const c = await checkImport(w.as.pm, input);
    expect(c.rows.map((x) => x.ok)).toEqual([true, false, false, false, false, true, false, true]);
    const errors = (n: number) => c.issues.filter((i) => i.row === n).map((i) => `${i.level}: ${i.message}`).join("|");
    expect(errors(2)).toContain("first seen in row 1");
    expect(errors(3)).toContain("already exists");
    expect(errors(4)).toMatch(/Revision "Z9" is not valid.*Date "31\/02\/2027" is not valid/);
    expect(errors(5)).toContain("Drawing number is missing");
    expect(errors(6)).toContain('warning: "Someone Else" is not a member');
    expect(errors(7)).toContain("Discipline is missing");
    expect(errors(8)).toContain("cannot prepare this discipline");
    const out = await commitImport(w.as.pm, input);
    expect(out).toMatchObject({ created: 3, skipped: 5 });
    const made = await byNumber(w, "OLD/STR/101"); // the client's own number, unchanged
    expect(made).toMatchObject({ status: "draft", dueDate: "2027-01-15", latestRevision: 2, assigneeId: w.people.structural });
    await expect(commitImport(w.as.pm, input)).rejects.toThrow(/No row can be imported/); // a second click creates nothing
    for (const role of ["architect", "structural", "mep", "contractor"] as const) await expect(checkImport(w.as[role], input)).rejects.toThrow(/Project Manager/);
  });
  it("numbering continues from the imported revision, and drafts are sent in bulk", async () => {
    const i = await byNumber(w, "OLD/STR/101");
    const bytes = await demoDrawing({ number: "OLD", title: "t", discipline: "STR", tower: "", floor: "", revision: 2 });
    const f = await uploadBytes(w.as.pm, "revision", "OLD-STR-101-R2.pdf", bytes, i.id); // PM onboards the existing file
    const rev = await addRevision(w.as.pm, i.id, { fileId: f.id, notes: "", version: i.version, confirmDuplicate: false });
    expect(rev.number).toBe(2);
    const other = await byNumber(w, "OLD/EL/103");
    expect(await bulkUpdate(w.as.pm, { ids: [i.id, other.id], op: { type: "send" } })).toMatchObject({ done: 1, skipped: ["OLD/EL/103: has no responsible person"] });
    expect((await item(i.id)).status).toBe("awaiting_ack");
  });
  it("reads CSV and its own template", async () => {
    const csv = await readRegister("a.csv", Buffer.from("Drawing Number,Title,Discipline\nX-1,\"Plan, ground\",ARC\n"));
    expect(csv.rows[0]!.slice(0, 2)).toEqual(["X-1", "Plan, ground"]);
    const t = await readRegister("t.xlsx", Buffer.from(await importTemplate(w.as.pm)));
    expect(Object.keys(t.mapping)).toHaveLength(11);
    expect((await checkImport(w.as.pm, { filename: "t", rows: t.rows, mapping: t.mapping })).rows.every((r) => r.ok)).toBe(true);
    await expect(readRegister("a.xls", Buffer.from("x"))).rejects.toThrow(/\.xlsx/);
    await expect(readRegister("a.xlsx", Buffer.from("junk"))).rejects.toThrow(/could not be read/);
    expect(guessMapping(["Foo", "Bar"])).toEqual({});
  });
  it("parses names, revisions and Indian dates", () => {
    expect(parseFilename("SKY-T1-L02-MEP-EL-0042-R03.pdf")).toEqual({ drawingNumber: "SKY-T1-L02-MEP-EL-0042", revision: 3, discipline: "MEP", service: "EL", floor: "L02", tower: "T1" });
    expect(parseFilename("sky t1 l02 str 0018 rev 2 (1).pdf")).toMatchObject({ revision: 2 });
    expect(parseFilename("Tower plan.dwg")).toMatchObject({ drawingNumber: "Tower-plan", revision: null });
    expect(["R0", "Rev 02", "3", "A", "R100"].map(parseRevision)).toEqual([0, 2, 3, null, null]);
    expect(["05/12/2026", "5-1-27", "12 Dec 2026", "2026-12-05", "31/02/2026", "soon"].map(parseDate)).toEqual(["2026-12-05", "2027-01-05", "2026-12-12", "2026-12-05", null, null]);
  });
  it("suggests where files belong and never guesses silently", async () => {
    const r = await matchFiles(w.as.structural, { files: [{ name: "sky_t1_l02_STR_0018-R00.pdf" }, { name: "scan001.pdf", text: "TITLE SLAB LAYOUT DRG SKY-T1-L02-STR-0018 SCALE NTS" }, { name: "holiday-photo.pdf" }, { name: "SKY-T1-L03-STR-0011-R01.pdf" }] });
    expect(r[0]).toMatchObject({ confidence: "exact", revision: 0, blocked: null, match: { label: "SKY-T1-L02-STR-0018" } });
    expect(r[1]).toMatchObject({ confidence: "check", match: { label: "SKY-T1-L02-STR-0018" } });
    expect(r[2]).toMatchObject({ confidence: "none", match: null });
    expect(r[3]!.blocked).toMatch(/stage/); // under review: no new file may be added
    expect((await matchFiles(w.as.contractor, { files: [{ name: "SKY-T1-L02-STR-0018-R00.pdf" }] }))[0]!.match).toBeNull();
  });
});

describe("risk and search", () => {
  it("the score is the sum of its visible reasons", () => {
    const base = { status: "in_progress" as const, priority: "normal" as const, dueDate: addDays("2026-12-05", -4), ownerSince: new Date("2026-12-01"), dependents: 5, openRfis: 1 };
    const r = riskScore(base, DEFAULT_SETTINGS, "2026-12-05", new Date("2026-12-05T10:00:00Z"));
    expect(r.factors.map((f) => [f.label, f.points])).toEqual([["4 days overdue", 24], ["5 drawings waiting for it", 40], ["1 open site query", 10]]);
    expect(r.score).toBe(74);
    expect(riskScore({ ...base, dueDate: "2027-01-01", dependents: 0, openRfis: 0 }, DEFAULT_SETTINGS, "2026-12-05").score).toBe(0);
    expect(downstream("a", new Map([["a", ["b"]], ["b", ["c", "a"]]])).sort()).toEqual(["b", "c"]);
  });
  it("search returns only what the person may open", async () => {
    const groups = async (role: (typeof ROLES)[number], q: string) => [...new Set((await globalSearch(w.as[role], q)).map((h) => h.group))];
    expect(await groups("pm", "STR-0011")).toEqual(["Drawings", "Files"]);
    expect(await groups("contractor", "STR-0011")).toEqual([]);
    expect(await groups("pm", "RFI-0001")).toContain("Site queries");
    expect(await globalSearch(w.as.pm, "100%_\\")).toEqual([]);
    const done = await db.select().from(workItems).where(and(eq(workItems.projectId, w.projectId), inArray(workItems.status, ["issued"]), isNotNull(workItems.releasedRevisionId), lt(workItems.createdAt, new Date()))).limit(1);
    expect((await globalSearch(w.as.contractor, done[0]!.drawingNumber!))[0]!.link).toBe(`/drawings/${done[0]!.id}`);
  });
});
