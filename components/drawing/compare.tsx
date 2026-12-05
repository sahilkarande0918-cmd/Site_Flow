"use client";
import { ArrowLeftRight, Layers } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Notice } from "@/components/ui";
import { cn } from "@/lib/cn";
import { REVISION_STATUS_LABEL, type RevisionStatus, revLabel } from "@/lib/domain";
import { openPdf } from "@/lib/pdf";
import { fmtDate } from "@/lib/time";
import { PdfView } from "./pdf-view";

type Rev = { id: string; number: number; status: RevisionStatus; notes: string; uploadedAt: Date | null; kind: "pdf" | "image" };
const url = (r: Rev) => `/api/revisions/${r.id}/file?original=1`; // the originals, so the control strip is not seen as a change

export function Compare({ list, initial, tz }: { list: Rev[]; initial: [string, string]; tz: string }) {
  const [ids, setIds] = useState(initial);
  const [page, setPage] = useState(1);
  const [overlay, setOverlay] = useState(false);
  const pair = ids.map((i) => list.find((r) => r.id === i)!) as [Rev, Rev];
  const select = (side: 0 | 1) => (
    <select
      aria-label={side ? "Newer revision" : "Older revision"}
      className="field max-w-72"
      value={ids[side]}
      onChange={(e) => {
        setIds(side ? [ids[0], e.target.value] : [e.target.value, ids[1]]);
        setPage(1);
      }}
    >
      {list.map((r) => (
        <option key={r.id} value={r.id}>
          {revLabel(r.number)}, {REVISION_STATUS_LABEL[r.status].toLowerCase()}, {fmtDate(r.uploadedAt, tz)}
        </option>
      ))}
    </select>
  );
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {select(0)}
        <Button variant="ghost" size="sm" aria-label="Swap sides" onClick={() => setIds([ids[1], ids[0]])}>
          <ArrowLeftRight />
        </Button>
        {select(1)}
        <Button variant={overlay ? "primary" : "secondary"} aria-pressed={overlay} onClick={() => setOverlay(!overlay)} className="ml-auto">
          <Layers /> {overlay ? "Show side by side" : "Highlight differences"}
        </Button>
      </div>
      {overlay ? (
        <Overlay a={pair[0]} b={pair[1]} page={page} onPage={setPage} />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {pair.map((r, i) => (
            <div key={i} className="min-w-0">
              <PdfView key={r.id} url={url(r)} kind={r.kind} page={page} onPage={setPage} className="h-[56dvh] lg:h-[calc(100dvh-280px)]" toolbar={<span className="ml-1 font-semibold">{revLabel(r.number)}</span>} />
              <p className="mt-2 px-1 text-[13px] text-muted">{r.notes || "No revision note."}</p>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

const MAX = 2200;
async function raster(r: Rev, page: number): Promise<{ c: HTMLCanvasElement; pages: number }> {
  const c = document.createElement("canvas");
  if (r.kind === "image") {
    const i = new Image();
    i.src = url(r);
    await i.decode();
    const s = Math.min(1, MAX / i.naturalWidth);
    [c.width, c.height] = [i.naturalWidth * s, i.naturalHeight * s];
    c.getContext("2d")!.drawImage(i, 0, 0, c.width, c.height);
    return { c, pages: 1 };
  }
  const doc = await openPdf(url(r));
  const p = await doc.getPage(Math.min(page, doc.numPages));
  const base = p.getViewport({ scale: 1 });
  const viewport = p.getViewport({ scale: MAX / base.width });
  [c.width, c.height] = [Math.floor(viewport.width), Math.floor(viewport.height)];
  await p.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport }).promise;
  const pages = doc.numPages;
  await doc.loadingTask.destroy();
  return { c, pages };
}

/** Pixels only in the older revision become red, only in the newer one green, unchanged lines stay grey. */
function Overlay({ a, b, page, onPage }: { a: Rev; b: Rev; page: number; onPage: (p: number) => void }) {
  const out = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"busy" | "done" | "error">("busy");
  const [info, setInfo] = useState({ pages: 1, changed: 0 });
  useEffect(() => {
    let gone = false;
    void (async () => {
      setState("busy");
      try {
        const [x, y] = await Promise.all([raster(a, page), raster(b, page)]);
        if (gone || !out.current) return;
        const [w, h] = [Math.max(x.c.width, y.c.width), Math.max(x.c.height, y.c.height)];
        const [pa, pb] = [x.c, y.c].map((c) => {
          const t = document.createElement("canvas");
          [t.width, t.height] = [w, h];
          const g = t.getContext("2d", { willReadFrequently: true })!;
          g.fillStyle = "#fff";
          g.fillRect(0, 0, w, h);
          g.drawImage(c, 0, 0);
          return g.getImageData(0, 0, w, h);
        }) as [ImageData, ImageData];
        const ink = (d: Uint8ClampedArray, i: number) => 255 - (d[i]! * 0.3 + d[i + 1]! * 0.59 + d[i + 2]! * 0.11);
        const res = new ImageData(w, h);
        let changed = 0;
        for (let i = 0; i < res.data.length; i += 4) {
          const [m, n] = [ink(pa.data, i), ink(pb.data, i)];
          const diff = n - m;
          const c = Math.abs(diff) > 60 ? (diff > 0 ? [63, 122, 60] : [196, 58, 44]) : (() => { const v = 255 - Math.max(m, n) * 0.45; return [v, v, v]; })();
          if (Math.abs(diff) > 60) changed++;
          [res.data[i], res.data[i + 1], res.data[i + 2], res.data[i + 3]] = [c[0]!, c[1]!, c[2]!, 255];
        }
        [out.current.width, out.current.height] = [w, h];
        out.current.getContext("2d")!.putImageData(res, 0, 0);
        setInfo({ pages: Math.max(x.pages, y.pages), changed: changed / (w * h) });
        setState("done");
      } catch {
        if (!gone) setState("error");
      }
    })();
    return () => {
      gone = true;
    };
  }, [a, b, page]);
  return (
    <div>
      <Notice className="mb-3">
        <span className="font-semibold">Visual aid only.</span> It compares pixels. A change in scale or sheet position shows as a difference, and it does not check engineering correctness or find every clash.
      </Notice>
      <div className="mb-2 flex flex-wrap items-center gap-5 text-[13px]">
        <span className="flex items-center gap-2"><span className="size-3 rounded-[3px] bg-[#c43a2c]" /> Only in {revLabel(a.number)}</span>
        <span className="flex items-center gap-2"><span className="size-3 rounded-[3px] bg-[#3f7a3c]" /> Only in {revLabel(b.number)}</span>
        {state === "done" && !info.changed && <span className="font-medium">No visible difference on this page.</span>}
        {info.pages > 1 && (
          <span className="ml-auto flex items-center gap-2">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
            {page} / {info.pages}
            <Button size="sm" variant="secondary" disabled={page >= info.pages} onClick={() => onPage(page + 1)}>Next</Button>
          </span>
        )}
      </div>
      <div className="scroll-x rounded-card bg-[#dedcd6] p-3">
        {state === "error" && <Notice tone="overdue">The two revisions could not be compared. Open them side by side instead.</Notice>}
        {state === "busy" && <div className="flex h-72 animate-pulse items-center justify-center rounded-xl bg-white/60 text-muted" role="status">Comparing</div>}
        <canvas ref={out} className={cn("w-full min-w-[700px] rounded-md bg-white", state !== "done" && "hidden")} role="img" aria-label="Differences between the two revisions" />
      </div>
    </div>
  );
}
