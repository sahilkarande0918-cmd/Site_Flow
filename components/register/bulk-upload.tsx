"use client";
import { CircleCheck, LoaderCircle, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { FileDrop } from "@/components/file-drop";
import { ItemPicker, type Picked } from "@/components/item-picker";
import { Badge, Bar, Button, Card, CardHead, Check, PageHead } from "@/components/ui";
import { api, ApiError } from "@/lib/client";
import { extOf, revLabel } from "@/lib/domain";
import { firstPageText } from "@/lib/pdf";
import { plural } from "@/lib/time";
import { uploadFile } from "@/lib/upload";
import type { FileMatch } from "@/server/importer";

type Row = { file: File; m: FileMatch; target: Picked | null; ok: boolean; state: "ready" | "busy" | "done" | "error"; pct: number; message?: string; duplicate?: boolean };

export function BulkUpload({ pm }: { pm: boolean }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState("");
  const patch = (i: number, c: Partial<Row>) => setRows((rs) => rs.map((r, n) => (n === i ? { ...r, ...c } : r)));

  async function add(files: File[]) {
    if (!files.length) return;
    setBusy("Reading file names");
    try {
      // The title block is read here in the browser. Only text needed to find the number is sent to our server.
      const input = await Promise.all(files.slice(0, 100).map(async (f) => ({ name: f.name, text: extOf(f.name) === "pdf" ? await firstPageText(f).catch(() => undefined) : undefined })));
      const found = await api<FileMatch[]>("/api/import/match", { body: { files: input } });
      setRows((rs) => [...rs, ...found.map((m, i): Row => ({ file: files[i]!, m, target: m.match, ok: m.confidence === "exact" && !m.blocked, state: "ready", pct: 0 }))]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The files could not be read.");
    } finally {
      setBusy("");
    }
  }
  async function send() {
    setBusy("Uploading");
    let done = 0;
    for (const [i, r] of rows.entries()) {
      if (!r.ok || !r.target || r.state === "done") continue;
      patch(i, { state: "busy", pct: 0, message: undefined });
      try {
        const up = await uploadFile(r.file, { kind: "revision", workItemId: r.target.id }, (pct) => patch(i, { pct }));
        // The version is read again for each file, in case two files in this batch belong to the same drawing.
        const [now] = await api<FileMatch[]>("/api/import/match", { body: { files: [{ name: r.target.label }] } });
        await api(`/api/items/${r.target.id}/revisions`, { body: { fileId: up.id, notes: "", version: now?.match?.id === r.target.id ? now.match.version : r.m.match?.version, confirmDuplicate: !!r.duplicate } });
        patch(i, { state: "done", pct: 100 });
        done++;
      } catch (e) {
        patch(i, { state: "error", message: e instanceof Error ? e.message : "Failed", duplicate: e instanceof ApiError && e.code === "duplicate_file", ok: false });
      }
    }
    setBusy("");
    if (done) toast.success(`${plural(done, "drawing")} attached`);
  }
  const ready = rows.filter((r) => r.ok && r.target && r.state !== "done").length;
  return (
    <>
      <PageHead title="Upload drawing files" note="Files are matched to the register by drawing number. You confirm every match that is not certain." crumbs={[{ label: "Drawings", href: "/drawings" }, { label: "Upload files" }]} />
      <Card className="p-6">
        <FileDrop multiple files={[]} onChange={add} disabled={!!busy} hint="PDF for review in the browser. DWG, DXF, IFC, RVT, Excel, Word and images are stored too. Up to 100 MB each" />
        <p className="mt-3 text-[13px] text-muted" aria-live="polite">
          {busy || (pm ? "As Project Manager you can attach files to drafts that have not been sent yet." : "You can attach files to drawings that are with you.")}
        </p>
      </Card>
      {rows.length > 0 && (
        <Card className="mt-3">
          <CardHead
            title={plural(rows.length, "file")}
            action={
              <Button disabled={!ready || !!busy} onClick={send}>
                {busy === "Uploading" ? "Uploading" : `Attach ${plural(ready, "file")}`}
              </Button>
            }
          />
          <ul className="divide-y divide-line">
            {rows.map((r, i) => (
              <li key={i} className="grid items-center gap-x-5 gap-y-2 py-4 lg:grid-cols-[1.1fr_1.4fr_1fr]">
                <div className="min-w-0">
                  <p className="truncate font-medium">{r.file.name}</p>
                  <p className="text-xs text-muted">{r.m.revision === null ? "No revision in the name" : `Named ${revLabel(r.m.revision)}`}</p>
                </div>
                <div>
                  {r.state === "done" ? (
                    <Link href={`/drawings/${r.target!.id}`} className="font-medium underline">
                      {r.target!.label}
                    </Link>
                  ) : (
                    <ItemPicker value={r.target} onChange={(t) => patch(i, { target: t, ok: false, state: "ready", message: undefined })} />
                  )}
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  {r.state === "done" && (
                    <Badge tone="approved">
                      <CircleCheck className="size-3.5" /> Attached
                    </Badge>
                  )}
                  {r.state === "busy" && (
                    <span className="flex w-full items-center gap-3">
                      <LoaderCircle className="size-4 animate-spin" /> <Bar value={r.pct} max={100} className="flex-1" />
                    </span>
                  )}
                  {(r.state === "ready" || r.state === "error") && (
                    <>
                      {r.target && (
                        <Check
                          label={r.duplicate ? "Attach the same file again" : r.m.confidence === "exact" && r.target.id === r.m.match?.id ? "Number agrees" : "I have checked this match"}
                          checked={r.ok}
                          disabled={!!r.m.blocked && r.target.id === r.m.match?.id}
                          onChange={(e) => patch(i, { ok: e.target.checked })}
                        />
                      )}
                      <span className="text-xs text-muted">{r.target?.id === r.m.match?.id ? (r.m.blocked ?? (r.m.confidence === "exact" ? "" : r.m.how)) : r.target ? "" : r.m.how}</span>
                      {r.message && (
                        <span className="flex gap-1.5 text-xs text-overdue-ink">
                          <TriangleAlert className="size-3.5 shrink-0" /> {r.message}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
