"use client";
import { ChevronLeft, ChevronRight, Download, Maximize, Minus, Plus, ScanLine } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { type PointerEvent, type ReactNode, type Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { IconButton, Notice } from "@/components/ui";
import { cn } from "@/lib/cn";
import { openPdf } from "@/lib/pdf";

export type Shape = { type: "pin"; x: number; y: number } | { type: "rect"; x: number; y: number; w: number; h: number };
export type Mark = { id: string; page: number; shape: Shape; n: number; resolved: boolean; active: boolean };
export type ViewHandle = { goTo: (page: number, y?: number) => void; canvas: () => HTMLCanvasElement | null };
type Props = {
  url: string;
  kind: "pdf" | "image";
  download?: string;
  marks?: Mark[];
  onMark?: (id: string) => void;
  tool?: "pin" | "rect" | null;
  onDraw?: (page: number, s: Shape) => void;
  page?: number;
  onPage?: (p: number) => void;
  onPages?: (n: number) => void;
  toolbar?: ReactNode;
  banner?: ReactNode;
  className?: string;
  ref?: Ref<ViewHandle>;
};
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** One page at a time, rendered sharply at any zoom. Marks are placed in fractions of the page, so they never drift. */
export function PdfView({ url, kind, download, marks = [], onMark, tool = null, onDraw, page: outer, onPage, onPages, toolbar, banner, className, ref }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [inner, setInner] = useState(1);
  const [pages, setPages] = useState(1);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [width, setWidth] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [error, setError] = useState("");
  const [drag, setDrag] = useState<{ x: number; y: number; x2: number; y2: number } | null>(null);
  const page = clamp(outer ?? inner, 1, pages);
  const setPage = useCallback((p: number) => (onPage ? onPage(p) : setInner(p)), [onPage]);

  useEffect(() => {
    let gone = false;
    let opened: PDFDocumentProxy | null = null;
    if (kind === "image") {
      const i = new Image();
      i.onload = () => !gone && setImg(i);
      i.onerror = () => !gone && setError("The image could not be opened.");
      i.src = url;
    } else
      openPdf(url).then(
        (d) => {
          if (gone) return void d.loadingTask.destroy();
          opened = d;
          setDoc(d);
          setPages(d.numPages);
          onPages?.(d.numPages);
        },
        (e: Error) => !gone && setError(e.name === "PasswordException" ? "This PDF is protected by a password. Upload an unprotected copy." : "The drawing could not be opened. Reload the page and try again."),
      );
    return () => {
      gone = true;
      void opened?.loadingTask.destroy();
    };
  }, [url, kind, onPages]);

  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!width || !(doc || img)) return;
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    void (async () => {
      const p = doc && (await doc.getPage(page));
      if (cancelled) return;
      const base = p ? p.getViewport({ scale: 1 }) : { width: img!.naturalWidth, height: img!.naturalHeight };
      const scale = ((width - 24) / base.width) * (zoom === "fit" ? 1 : zoom);
      const w = Math.floor(base.width * scale);
      const h = Math.floor(base.height * scale);
      // Phones limit canvas memory: stay below 16 megapixels and let the browser scale beyond that.
      const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(16_000_000 / (w * h)));
      const off = document.createElement("canvas");
      off.width = Math.floor(w * ratio);
      off.height = Math.floor(h * ratio);
      const ctx = off.getContext("2d")!;
      if (p) {
        const t = p.render({ canvas: off, canvasContext: ctx, viewport: p.getViewport({ scale: scale * ratio }) });
        task = t;
        try {
          await t.promise;
        } catch {
          return; // a newer zoom or page replaced this one
        }
      } else ctx.drawImage(img!, 0, 0, off.width, off.height);
      if (cancelled || !canvas.current) return;
      // Painted off screen first, so changing zoom never flashes white.
      canvas.current.width = off.width;
      canvas.current.height = off.height;
      canvas.current.getContext("2d")!.drawImage(off, 0, 0);
      setSize({ w, h });
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, img, page, zoom, width]);

  useImperativeHandle(ref, () => ({
    goTo: (p, y) => {
      setPage(p);
      if (y !== undefined) requestAnimationFrame(() => box.current?.scrollTo({ top: y * size.h - box.current.clientHeight / 2, behavior: "smooth" }));
    },
    canvas: () => canvas.current,
  }));

  const at = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
  };
  const z = zoom === "fit" ? 1 : zoom;
  const ready = size.w > 0;
  return (
    <div ref={root} className={cn("flex min-h-0 flex-col overflow-hidden rounded-card bg-[#dedcd6]", className)}>
      <div className="flex flex-wrap items-center gap-1.5 bg-card px-3 py-2">
        <IconButton label="Previous page" className="size-9" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          <ChevronLeft />
        </IconButton>
        <span className="tabular px-1 text-[13px] whitespace-nowrap">
          {page} / {pages}
        </span>
        <IconButton label="Next page" className="size-9" disabled={page >= pages} onClick={() => setPage(page + 1)}>
          <ChevronRight />
        </IconButton>
        <span className="mx-1 h-5 w-px bg-line" />
        <IconButton label="Zoom out" className="size-9" disabled={z <= 0.5} onClick={() => setZoom(Math.max(0.5, +(z - 0.25).toFixed(2)))}>
          <Minus />
        </IconButton>
        <span className="tabular w-11 text-center text-[13px]">{Math.round(z * 100)}%</span>
        <IconButton label="Zoom in" className="size-9" disabled={z >= 6} onClick={() => setZoom(Math.min(6, +(z + (z >= 2 ? 0.5 : 0.25)).toFixed(2)))}>
          <Plus />
        </IconButton>
        <IconButton label="Fit to width" className="size-9" onClick={() => setZoom("fit")}>
          <ScanLine />
        </IconButton>
        <IconButton label="Full screen" className="size-9 max-sm:hidden" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : root.current?.requestFullscreen())}>
          <Maximize />
        </IconButton>
        {toolbar}
        {download && (
          <a href={download} aria-label="Download" title="Download" className="ml-auto inline-flex size-9 items-center justify-center rounded-full bg-[#eceae6] hover:bg-[#e0ded8]">
            <Download className="size-[18px]" />
          </a>
        )}
      </div>
      {banner}
      <div ref={box} className="relative min-h-0 flex-1 overflow-auto overscroll-contain p-3" tabIndex={0} aria-label="Drawing">
        {error ? (
          <Notice tone="overdue">{error}</Notice>
        ) : (
          <>
            {!ready && <div className="absolute inset-3 animate-pulse rounded-xl bg-white/60" role="status" aria-label="Opening the drawing" />}
            <div
              className={cn("relative mx-auto bg-white shadow-[0_4px_22px_-8px_rgb(17_17_17/0.3)]", tool && "cursor-crosshair touch-none")}
              style={{ width: size.w || "100%", height: size.h || undefined }}
              onPointerDown={(e) => {
                if (!tool || e.button) return;
                const p = at(e);
                if (tool === "pin") return onDraw?.(page, { type: "pin", ...p });
                e.currentTarget.setPointerCapture(e.pointerId);
                setDrag({ ...p, x2: p.x, y2: p.y });
              }}
              onPointerMove={(e) => {
                if (!drag) return;
                const p = at(e);
                setDrag({ ...drag, x2: p.x, y2: p.y });
              }}
              onPointerUp={() => {
                if (!drag) return;
                const r = { x: Math.min(drag.x, drag.x2), y: Math.min(drag.y, drag.y2), w: Math.abs(drag.x2 - drag.x), h: Math.abs(drag.y2 - drag.y) };
                setDrag(null);
                if (r.w > 0.005 && r.h > 0.005) onDraw?.(page, { type: "rect", ...r });
              }}
            >
              <canvas ref={canvas} className="block size-full" role="img" aria-label={`Page ${page}`} />
              {ready &&
                marks.filter((m) => m.page === page).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => onMark?.(m.id)}
                    aria-label={`Comment ${m.n}`}
                    className={cn("group absolute", m.shape.type === "rect" ? "rounded-[4px] border-2" : "-mt-3 -ml-3 size-6 rounded-full", m.shape.type === "rect" && (m.resolved ? "border-[#8aa077]" : "border-overdue-ink"), m.active && m.shape.type === "rect" && "bg-sand/25")}
                    style={m.shape.type === "rect" ? { left: `${m.shape.x * 100}%`, top: `${m.shape.y * 100}%`, width: `${m.shape.w * 100}%`, height: `${m.shape.h * 100}%` } : { left: `${m.shape.x * 100}%`, top: `${m.shape.y * 100}%` }}
                  >
                    <span className={cn("tabular absolute flex size-6 items-center justify-center rounded-full text-[11px] font-bold text-white ring-2 ring-white transition-transform group-hover:scale-110", m.resolved ? "bg-[#6d8659]" : "bg-overdue-ink", m.active && "scale-125", m.shape.type === "rect" ? "-top-3 -left-3" : "inset-0")}>{m.n}</span>
                  </button>
                ))}
              {drag && <div className="pointer-events-none absolute border-2 border-ink bg-sand/25" style={{ left: `${Math.min(drag.x, drag.x2) * 100}%`, top: `${Math.min(drag.y, drag.y2) * 100}%`, width: `${Math.abs(drag.x2 - drag.x) * 100}%`, height: `${Math.abs(drag.y2 - drag.y) * 100}%` }} />}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
