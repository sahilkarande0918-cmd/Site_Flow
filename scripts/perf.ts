// Measures the main queries on a project with many work items. Uses its own demo organisation and deletes it again.
// Usage: npm run perf            (10,000 items)
//        npm run perf -- 20000
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { loadActor } from "../server/auth/session";
import { metrics, trends, workload } from "../server/dashboard";
import { auditEvents, db, dependencies, pool, workItems } from "../server/db";
import { createDemoWorkspace, deleteDemoWorkspace } from "../server/demo/seed";
import { bottlenecks } from "../server/insights";
import { listRegister, registerQuery } from "../server/register";
import { exportRegisterFile, exportReport } from "../server/reports";
import { globalSearch } from "../server/search";
import { bulkUpdate, transition } from "../server/workflow";

const N = Number(process.argv[2] ?? 10_000);
async function main() {
  const w = await createDemoWorkspace();
  const extra = N - 150;
  const status = ["assigned", "in_progress", "awaiting_review", "awaiting_ack", "completed", "awaiting_issue", "draft", "changes_requested"] as const;
  const disciplines = ["ARC", "STR", "MEP"] as const;
  const roles = ["architect", "structural", "mep"] as const;
  const rows = Array.from({ length: extra }, (_, i) => {
    const d = i % 3;
    const s = status[i % status.length]!;
    const since = new Date(Date.now() - ((i % 40) + 1) * 86_400_000);
    return {
      id: randomUUID(), orgId: w.orgId, projectId: w.projectId, code: `WI-${String(i + 1001).padStart(5, "0")}`,
      drawingNumber: `PERF-T${(i % 9) + 1}-L${String(i % 30).padStart(2, "0")}-${disciplines[d]}-${String(i).padStart(5, "0")}`,
      title: `Synthetic ${["floor plan", "slab layout", "lighting layout"][d]} ${i}`, tower: `T${(i % 9) + 1}`, floor: `L${String(i % 30).padStart(2, "0")}`,
      discipline: disciplines[d]!, template: (["architectural", "structural", "mep"] as const)[d]!, status: s,
      assigneeId: w.people[roles[d]!], reviewerId: w.people.architect, ownerId: s === "completed" ? null : w.people[roles[d]!],
      ownerSince: since, stageSince: since, createdAt: new Date(Date.now() - 60 * 86_400_000),
      dueDate: new Date(Date.now() + ((i % 60) - 8) * 86_400_000).toISOString().slice(0, 10),
      approvedAt: s === "completed" || s === "awaiting_issue" ? since : null,
    };
  });
  for (let i = 0; i < rows.length; i += 1000) {
    const part = rows.slice(i, i + 1000);
    await db.insert(workItems).values(part);
    await db.insert(auditEvents).values(part.map((r) => ({ orgId: w.orgId, projectId: w.projectId, action: "submit", resource: "work_item", workItemId: r.id, createdAt: r.ownerSince })));
    const edges = part.flatMap((r, k) => (k % 3 && part[k - 1] ? [{ workItemId: r.id, dependsOnId: part[k - 1]!.id, projectId: w.projectId }] : []));
    if (edges.length) await db.insert(dependencies).values(edges);
  }
  await db.execute(sql`analyze`);
  const pm = (await loadActor({ o: w.orgId, u: w.people.pm, p: w.projectId }))!;
  const mep = (await loadActor({ o: w.orgId, u: w.people.mep, p: w.projectId }))!;
  const q = (o: object) => registerQuery.parse(o);
  const one = rows.find((r) => r.status === "assigned")!;
  const tests: [string, () => Promise<unknown>][] = [
    ["Register, first page by deadline", () => listRegister(pm, q({}))],
    ["Register, page 200", () => listRegister(pm, q({ page: 200 }))],
    ["Register, search by number", () => listRegister(pm, q({ q: "STR-04321" }))],
    ["Register, blocked items", () => listRegister(pm, q({ flag: "blocked" }))],
    ["Register as MEP Engineer", () => listRegister(mep, q({}))],
    ["Global search", () => globalSearch(pm, "slab layout 77")],
    ["Dashboard counts", () => metrics(pm)],
    ["Team workload", () => workload(pm)],
    ["Eight-week trend", () => trends(pm)],
    ["Bottleneck ranking", () => bottlenecks(pm, 8)],
    ["Change 200 deadlines", () => bulkUpdate(pm, { ids: rows.filter((r) => r.status === "in_progress").slice(0, 200).map((r) => r.id), op: { type: "deadline", dueDate: "2099-01-01", reason: "" } })],
    ["One workflow step", async () => transition((await loadActor({ o: w.orgId, u: one.assigneeId, p: w.projectId }))!, one.id, { action: "start", version: 1 }).catch(() => {})],
    ["Weekly report, PDF", () => exportReport(pm, "weekly", "pdf", {})],
    ["Register export, 5,000 rows, Excel", () => exportRegisterFile(pm, q({}), "xlsx")],
  ];
  console.log(`${N} work items, ${(await pool.query("select version()")).rows[0].version.split(" on ")[0]}, Node ${process.version}\n`);
  console.log("| Operation | Median | Slowest |\n| --- | ---: | ---: |");
  for (const [name, fn] of tests) {
    const t: number[] = [];
    const runs = /export|Change|PDF|step/.test(name) ? 3 : 7;
    await fn(); // warm up the connection and plan
    for (let i = 0; i < runs; i++) {
      const s = performance.now();
      await fn();
      t.push(performance.now() - s);
    }
    t.sort((a, b) => a - b);
    console.log(`| ${name} | ${t[Math.floor(runs / 2)]!.toFixed(0)} ms | ${t.at(-1)!.toFixed(0)} ms |`);
  }
  await deleteDemoWorkspace(w.orgId);
  await pool.end();
}
void main();
