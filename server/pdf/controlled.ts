import { degrees, PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import QRCode from "qrcode";

// pdf-lib's built-in fonts cover Latin text only. Anything else is replaced instead of failing the whole document.
const WINANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
export const pdfSafe = (s: string) =>
  [...s.replace(/₹/g, "Rs ").replace(/→/g, "->").replace(/\s+/g, " ")]
    .map((c) => ((c >= " " && c <= "~") || (c >= " " && c <= "ÿ") || WINANSI_EXTRA.includes(c) ? c : "?"))
    .join("");
export function fit(text: string, font: PDFFont, size: number, width: number): string {
  let t = pdfSafe(text);
  if (font.widthOfTextAtSize(t, size) <= width) return t;
  while (t.length > 1 && font.widthOfTextAtSize(t + "…", size) > width) t = t.slice(0, -1);
  return t.trimEnd() + "…";
}
export const INK = rgb(0.07, 0.07, 0.07);
export const MUTED = rgb(0.43, 0.42, 0.4);
export const SAND = rgb(0.867, 0.725, 0.557);
export const LINE = rgb(0.9, 0.89, 0.87);

export type Stamp = {
  drawingNumber: string;
  title: string;
  revision: string;
  approvedOn: string;
  approvedBy: string;
  verifyUrl: string;
  demo: boolean;
};

/**
 * Builds the controlled copy: every page is placed untouched on a slightly taller sheet, and the control details
 * go in the added strip below it, so no engineering information is covered. The original file is never modified.
 */
export async function controlledCopy(original: Uint8Array, ext: string, s: Stamp): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  out.setTitle(pdfSafe(`${s.drawingNumber} ${s.revision} controlled copy`));
  const regular = await out.embedFont(StandardFonts.Helvetica);
  const bold = await out.embedFont(StandardFonts.HelveticaBold);
  const qr = await out.embedPng(await QRCode.toBuffer(s.verifyUrl, { margin: 0, width: 240 }));
  const strip = (page: PDFPage, band: number) => {
    const w = page.getWidth();
    const k = band / 64;
    page.drawRectangle({ x: 0, y: 0, width: w, height: band, color: rgb(1, 1, 1) });
    page.drawRectangle({ x: 0, y: band - 2 * k, width: w, height: 2 * k, color: INK });
    const q = 48 * k;
    page.drawImage(qr, { x: w - q - 12 * k, y: 7 * k, width: q, height: q });
    const x = 14 * k;
    const room = w - q - 40 * k;
    page.drawText(fit("FINAL / CONTROLLED COPY", bold, 11 * k, room), { x, y: 43 * k, size: 11 * k, font: bold, color: INK });
    page.drawText(fit(`${s.drawingNumber}   Revision ${s.revision}   ${s.title}`, bold, 8.5 * k, room), { x, y: 29 * k, size: 8.5 * k, font: bold, color: INK });
    page.drawText(fit(`Approved ${s.approvedOn} by ${s.approvedBy}. Scan to check this is still the current revision.${s.demo ? "   DEMO - NOT FOR CONSTRUCTION" : ""}`, regular, 7.5 * k, room), { x, y: 16 * k, size: 7.5 * k, font: regular, color: MUTED });
  };
  // Scales with the sheet so the strip is legible on A0 and does not swamp A4.
  const bandFor = (w: number) => Math.max(52, Math.min(150, w * 0.055));

  if (ext === "pdf") {
    const src = await PDFDocument.load(original);
    for (const p of src.getPages()) {
      const box = p.getCropBox();
      const turn = ((p.getRotation().angle % 360) + 360) % 360;
      const [w, h] = turn % 180 ? [box.height, box.width] : [box.width, box.height];
      const band = bandFor(w);
      const page = out.addPage([w, h + band]);
      if (p.node.Contents()) {
        const e = await out.embedPage(p, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
        const at = { 0: [0, 0, 0], 90: [0, h, -90], 180: [w, h, 180], 270: [w, 0, 90] }[turn] ?? [0, 0, 0];
        page.drawPage(e, { x: at[0]!, y: at[1]! + band, rotate: degrees(at[2]!), width: box.width, height: box.height });
      }
      strip(page, band);
    }
  } else {
    const img = ext === "png" ? await out.embedPng(original) : await out.embedJpg(original);
    const scale = Math.min(1, 1684 / Math.max(img.width, img.height));
    const [w, h] = [img.width * scale, img.height * scale];
    const band = bandFor(w);
    const page = out.addPage([w, h + band]);
    page.drawImage(img, { x: 0, y: band, width: w, height: h });
    strip(page, band);
  }
  return out.save();
}
