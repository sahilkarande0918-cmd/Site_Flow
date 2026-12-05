"use client";
import type { PDFDocumentProxy } from "pdfjs-dist";

/** Loaded on first use only. The worker runs from our own origin. */
async function lib() {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  return pdfjs;
}
export async function openPdf(source: string | ArrayBuffer): Promise<PDFDocumentProxy> {
  const pdfjs = await lib();
  return pdfjs.getDocument({
    ...(typeof source === "string" ? { url: source } : { data: source }),
    // Signed links are for one request each, so the file is fetched whole. Scripts inside a PDF are never run.
    disableRange: true,
    disableStream: true,
    enableXfa: false,
  }).promise;
}
export async function firstPageText(f: File): Promise<string> {
  if (f.size > 25 * 1024 * 1024) return "";
  const doc = await openPdf(await f.arrayBuffer());
  try {
    const t = await (await doc.getPage(1)).getTextContent();
    return t.items.map((i) => ("str" in i ? i.str : "")).join(" ").replace(/\s+/g, " ").slice(-4000);
  } finally {
    await doc.loadingTask.destroy();
  }
}
