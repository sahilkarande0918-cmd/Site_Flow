"use client";
import { CircleCheck, Download, FileSpreadsheet, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FileDrop } from "@/components/file-drop";
import { Badge, Button, buttonClass, Card, CardHead, Empty, Field, LinkButton, Notice, PageHead } from "@/components/ui";
import { api } from "@/lib/client";
import { cn } from "@/lib/cn";
import { DISCIPLINE_LABEL, PRIORITY_LABEL, revLabel, SERVICES } from "@/lib/domain";
import { fmtDate, plural } from "@/lib/time";
import type { CheckedRow, Field as F } from "@/server/importer";

type Issue = { row: number; level: "error" | "warning"; message: string };
type Sheet = { filename: string; headers: string[]; rows: string[][]; mapping: Partial<Record<F, number>> };
const FIELDS: [F, string, boolean][] = [
  ["drawingNumber", "Drawing number", true],
  ["title", "Title", true],
  ["discipline", "Discipline", false],
  ["tower", "Tower or building", false],
  ["floor", "Floor or zone", false],
  ["drawingType", "Drawing type", false],
  ["workPackage", "Work package", false],
  ["revision", "Current revision", false],
  ["assignee", "Responsible person", false],
  ["priority", "Priority", false],
  ["dueDate", "Due date", false],
];

export function Importer() {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [checked, setChecked] = useState<{ rows: CheckedRow[]; issues: Issue[] } | null>(null);
  const [result, setResult] = useState<{ created: number; skipped: number; issues: Issue[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [only, setOnly] = useState<"all" | "problems">("all");
  const step = result ? 3 : checked ? 2 : sheet ? 1 : 0;
  async function work(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }
  const read = (f: File | undefined) =>
    f &&
    work(async () => {
      const body = new FormData();
      body.append("file", f);
      setSheet({ ...(await api<Omit<Sheet, "filename">>("/api/import", { method: "PUT", body })), filename: f.name });
    });
  const payload = sheet && { filename: sheet.filename, rows: sheet.rows, mapping: sheet.mapping };
  const check = () => work(async () => setChecked(await api("/api/import", { body: payload })));
  const commit = () => work(async () => setResult(await api("/api/import", { method: "PATCH", body: payload })));
  const restart = () => {
    setSheet(null);
    setChecked(null);
    setResult(null);
  };
  const issuesOf = (n: number) => (checked?.issues ?? []).filter((i) => i.row === n);
  const good = checked?.rows.filter((r) => r.ok).length ?? 0;
  const shown = (checked?.rows ?? []).filter((r) => only === "all" || issuesOf(r.row).length).slice(0, 300);
  return (
    <>
      <PageHead title="Import your Excel register" note="Your drawing numbers stay as they are. Nothing is created until you confirm." crumbs={[{ label: "Drawings", href: "/drawings" }, { label: "Import" }]}>
        <a href="/api/import" className={buttonClass({ variant: "secondary" })}>
          <Download /> Empty template
        </a>
      </PageHead>
      <ol className="no-bar mb-5 flex gap-2 overflow-x-auto" aria-label="Steps">
        {["Choose file", "Match columns", "Check rows", "Done"].map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} className={cn("flex h-9 items-center gap-2 rounded-full px-4 text-[13px] font-medium whitespace-nowrap", i === step ? "bg-ink text-white" : i < step ? "bg-sand-soft" : "bg-fill text-muted")}>
            {i + 1}. {s}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <Card className="mx-auto max-w-2xl p-6">
          <FileDrop files={[]} accept=".xlsx,.csv" disabled={busy} onChange={(f) => read(f[0])} hint="Excel (.xlsx) or CSV, up to 3,000 rows and 4 MB" />
          <p className="mt-4 text-[13px] text-muted" aria-live="polite">{busy ? "Reading the file" : "A title block or logo above the headings is fine. The headings are found automatically."}</p>
        </Card>
      )}

      {step === 1 && sheet && (
        <Card className="p-6">
          <CardHead title={`${sheet.filename}, ${plural(sheet.rows.length, "row")}`} note="Check that each field reads the right column of your sheet." />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FIELDS.map(([k, label, required]) => {
              const at = sheet.mapping[k];
              const sample = at === undefined ? "" : sheet.rows.map((r) => r[at]).find(Boolean);
              return (
                <Field key={k} label={label + (required ? " (required)" : "")} hint={sample ? `For example: ${sample.slice(0, 40)}` : undefined}>
                  <select
                    className={cn("field", required && at === undefined && "border-overdue-ink")}
                    value={at ?? ""}
                    onChange={(e) => {
                      const m = { ...sheet.mapping };
                      if (e.target.value === "") delete m[k];
                      else m[k] = Number(e.target.value);
                      setSheet({ ...sheet, mapping: m });
                    }}
                  >
                    <option value="">Not in my sheet</option>
                    {sheet.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </Field>
              );
            })}
          </div>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="ghost" onClick={restart}>
              Choose another file
            </Button>
            <Button disabled={busy || sheet.mapping.drawingNumber === undefined || sheet.mapping.title === undefined} onClick={check}>
              {busy ? "Checking" : "Check rows"}
            </Button>
          </div>
        </Card>
      )}

      {step === 2 && checked && (
        <>
          <div className="mb-3 grid gap-3 sm:grid-cols-3">
            <Notice tone="approved" icon={CircleCheck}>{plural(good, "row")} can be imported</Notice>
            <Notice tone={good < checked.rows.length ? "overdue" : "neutral"} icon={TriangleAlert}>{plural(checked.rows.length - good, "row")} with errors will be left out</Notice>
            <Notice tone="pending" icon={TriangleAlert}>{plural(checked.issues.filter((i) => i.level === "warning").length, "note")} to read</Notice>
          </div>
          <Card className="p-0">
            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex gap-1">
                {(["all", "problems"] as const).map((k) => (
                  <button key={k} type="button" aria-pressed={only === k} onClick={() => setOnly(k)} className={cn("h-8 rounded-full px-3.5 text-[13px] font-medium", only === k ? "bg-ink text-white" : "text-muted hover:bg-fill")}>
                    {k === "all" ? "All rows" : "Errors and notes"}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => setChecked(null)}>
                  Back to columns
                </Button>
                <Button size="sm" disabled={busy || !good} onClick={commit}>
                  {busy ? "Importing" : `Import ${plural(good, "drawing")}`}
                </Button>
              </div>
            </div>
            <div className="scroll-x max-h-[60vh] overflow-y-auto">
              <table className="w-full min-w-[900px] text-[13px]">
                <thead className="sticky top-0 bg-card text-left text-xs text-muted">
                  <tr>
                    {["Row", "Result", "Drawing", "Discipline", "Place", "Rev", "Responsible", "Due", "Priority"].map((h) => (
                      <th key={h} className="px-4 py-2 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.row} className="border-t border-line align-top">
                      <td className="tabular px-4 py-2.5 text-muted">{r.row}</td>
                      <td className="max-w-80 px-4 py-2.5">
                        <Badge tone={r.ok ? "approved" : "overdue"}>{r.ok ? "Ready" : "Left out"}</Badge>
                        {issuesOf(r.row).map((i, n) => (
                          <p key={n} className={cn("mt-1 text-xs", i.level === "error" ? "text-overdue-ink" : "text-pending-ink")}>
                            {i.message}
                          </p>
                        ))}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-medium">{r.drawingNumber}</span>
                        <span className="block text-muted">{r.title}</span>
                      </td>
                      <td className="px-4 py-2.5">{r.service ? SERVICES[r.service] : DISCIPLINE_LABEL[r.discipline]}</td>
                      <td className="px-4 py-2.5">{[r.tower, r.floor].filter(Boolean).join(", ")}</td>
                      <td className="px-4 py-2.5">{r.revision === null ? "" : revLabel(r.revision)}</td>
                      <td className="px-4 py-2.5">{r.assigneeName}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap">{r.dueDate ? fmtDate(r.dueDate) : ""}</td>
                      <td className="px-4 py-2.5">{PRIORITY_LABEL[r.priority]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!shown.length && <Empty title="No errors and no notes" />}
            </div>
            {checked.rows.length > 300 && only === "all" && <p className="p-4 text-[13px] text-muted">The first 300 rows are shown. All {checked.rows.length} were checked.</p>}
          </Card>
        </>
      )}

      {step === 3 && result && (
        <Card className="mx-auto max-w-2xl p-8 text-center">
          <span className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-approved text-approved-ink">
            <FileSpreadsheet className="size-6" />
          </span>
          <h2 className="text-xl font-semibold">{plural(result.created, "drawing")} added to the register</h2>
          <p className="mt-2 text-muted">
            {result.skipped > 0 && `${plural(result.skipped, "row")} left out. `}They are drafts. Select them in the register and choose Send drafts when you want the responsible people to start.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <LinkButton href="/drawings?status=draft&sort=updated">Open the drafts</LinkButton>
            <LinkButton href="/drawings/upload" variant="secondary">
              Add the drawing files
            </LinkButton>
            {result.issues.length > 0 && (
              <Button variant="secondary" onClick={() => saveIssues(result.issues)}>
                <Download /> Result report
              </Button>
            )}
            <Button variant="ghost" onClick={restart}>
              Import another file
            </Button>
          </div>
        </Card>
      )}
    </>
  );
}
function saveIssues(issues: Issue[]) {
  const csv = "﻿Row,Type,Message\r\n" + issues.map((i) => `${i.row},${i.level},"${i.message.replaceAll('"', '""')}"`).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "import-result.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}
