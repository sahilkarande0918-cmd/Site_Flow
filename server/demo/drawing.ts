import { degrees, PDFDocument, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import { fit, pdfSafe } from "@/server/pdf/controlled";
import type { Discipline } from "@/lib/domain";

// Original synthetic drawings for the demo project. They look like construction sheets but describe nothing real.

export type DemoSheet = {
  number: string;
  title: string;
  discipline: Discipline;
  service?: string | null;
  tower: string;
  floor: string;
  revision: number;
};

export function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const black = rgb(0.1, 0.1, 0.1);
const grey = rgb(0.62, 0.62, 0.62);
const light = rgb(0.85, 0.85, 0.85);
const red = rgb(0.72, 0.2, 0.15);
const W = 1191;
const H = 842;

export async function demoDrawing(s: DemoSheet): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setTitle(pdfSafe(`${s.number} R${s.revision}`));
  const page = doc.addPage([W, H]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const line = (x1: number, y1: number, x2: number, y2: number, thickness = 1, color = black, dash?: number[]) =>
    page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness, color, dashArray: dash });
  const box = (x: number, y: number, w: number, h: number, thickness = 1, color = black) =>
    page.drawRectangle({ x, y, width: w, height: h, borderWidth: thickness, borderColor: color });
  const label = (t: string, x: number, y: number, size = 8, f = font, color = black) =>
    page.drawText(pdfSafe(t), { x, y, size, font: f, color });

  page.drawText("DEMO  -  NOT FOR CONSTRUCTION", { x: 150, y: 170, size: 46, font: bold, color: rgb(0.94, 0.93, 0.91), rotate: degrees(24) });
  box(24, 24, W - 48, H - 48, 1.6);

  // Structural grid with bubbles
  const ox = 110;
  const oy = 130;
  const bays = [130, 110, 150, 120, 130];
  const rows = [165, 185, 165];
  const xs = bays.reduce((a, b) => [...a, a.at(-1)! + b], [ox]);
  const ys = rows.reduce((a, b) => [...a, a.at(-1)! + b], [oy]);
  const [x0, x1, y0, y1] = [xs[0]!, xs.at(-1)!, ys[0]!, ys.at(-1)!];
  xs.forEach((x, i) => {
    line(x, y0 - 34, x, y1 + 34, 0.5, grey, [10, 3, 2, 3]);
    page.drawCircle({ x, y: y1 + 46, size: 11, borderWidth: 0.9, borderColor: black });
    label(String(i + 1), x - 2.5, y1 + 43, 9, bold);
  });
  ys.forEach((y, i) => {
    line(x0 - 34, y, x1 + 34, y, 0.5, grey, [10, 3, 2, 3]);
    page.drawCircle({ x: x0 - 46, y, size: 11, borderWidth: 0.9, borderColor: black });
    label("ABCD"[i]!, x0 - 49, y - 3, 9, bold);
  });
  for (let i = 1; i < xs.length; i++) {
    line(xs[i - 1]!, y0 - 48, xs[i]!, y0 - 48, 0.5);
    label(String(bays[i - 1]! * 30), (xs[i - 1]! + xs[i]!) / 2 - 8, y0 - 45, 7);
  }

  const r = rng(s.number);
  const isArc = s.discipline === "ARC";
  const ink = isArc ? black : grey;
  // Outer walls and partitions. A revision moves one partition, so comparison shows a real difference.
  for (const d of [0, 7]) box(x0 - d, y0 - d, x1 - x0 + 2 * d, y1 - y0 + 2 * d, isArc ? 1.5 : 0.7, ink);
  const shift = s.revision * 16;
  const wall = (ax: number, ay: number, bx: number, by: number) => {
    line(ax, ay, bx, by, isArc ? 1.3 : 0.6, ink);
    if (ax === bx) line(ax + 5, ay, bx + 5, by, isArc ? 1.3 : 0.6, ink);
    else line(ax, ay + 5, bx, by + 5, isArc ? 1.3 : 0.6, ink);
  };
  const corridor = ys[1]! + 40 + Math.round(r() * 30);
  wall(x0, corridor, x1, corridor);
  wall(x0, corridor + 48, x1, corridor + 48);
  const cut = [xs[1]!, xs[2]! + 20 + shift, xs[3]!, xs[4]! - 18];
  for (const x of cut) {
    wall(x, y0, x, corridor);
    const up = x + (r() > 0.5 ? 24 : -20);
    wall(up, corridor + 48, up, y1);
  }
  const rooms = ["LIVING", "BEDROOM 1", "KITCHEN", "BEDROOM 2", "BALCONY"];
  if (isArc) {
    [x0, ...cut].forEach((x, i) => label(rooms[i]!, x + 18, y0 + 60, 8.5));
    label("CORRIDOR", (x0 + x1) / 2 - 20, corridor + 20, 8.5);
  }

  if (isArc)
    for (const x of [x0, ...cut]) {
      line(x + 26, corridor, x + 26, corridor - 26, 0.9);
      page.drawSvgPath("M 0 0 A 26 26 0 0 0 26 26", { x: x + 26, y: corridor, borderWidth: 0.6, borderColor: black, rotate: degrees(-90), scale: 1 });
      box(x + 50, y0 - 7, 34, 7, 1);
    }
  else if (s.discipline === "STR") drawStructure(page, xs, ys, s.revision, label);
  else drawServices(page, s.service ?? "EL", xs, ys, corridor, r, s.revision, label);

  if (s.revision > 0) {
    const cx = cut[1]! + 3;
    const at = (i: number) => `${(52 * Math.cos((i / 14) * Math.PI * 2)).toFixed(1)} ${(66 * Math.sin((i / 14) * Math.PI * 2)).toFixed(1)}`;
    const cloud = `M ${at(0)} ${Array.from({ length: 14 }, (_, i) => `A 14 14 0 0 1 ${at(i + 1)}`).join(" ")}`;
    page.drawSvgPath(cloud, { x: cx, y: y0 + 78, borderWidth: 1, borderColor: red });
    page.drawSvgPath("M 0 16 L 9 0 L 18 16 Z", { x: cx + 52, y: y0 + 148, borderWidth: 1, borderColor: red });
    label(String(s.revision), cx + 58.5, y0 + 134.5, 8, bold, red);
  }

  // Title block
  const tx = 905;
  box(tx, 24, W - 24 - tx, H - 48, 1.2);
  const tw = W - 24 - tx - 24;
  const row = (y: number, k: string, v: string, size = 11) => {
    label(k, tx + 12, y + size + 5, 6.5, font, grey);
    page.drawText(fit(v, bold, size, tw), { x: tx + 12, y, size, font: bold, color: black });
    line(tx, y - 10, W - 24, y - 10, 0.6, light);
  };
  label("SKYLINE RESIDENCES", tx + 12, 780, 15, bold);
  label("Pune, Maharashtra", tx + 12, 764, 8.5, font, grey);
  line(tx, 750, W - 24, 750, 1);
  label("NOTES", tx + 12, 730, 8, bold);
  [
    "1. Synthetic sheet produced for product demonstration.",
    "2. All dimensions in millimetres, not to scale.",
    "3. Do not use for any real construction work.",
    `4. Read with related ${isArc ? "structural and services" : "architectural"} sheets.`,
  ].forEach((t, i) => label(t, tx + 12, 714 - i * 13, 7.2));
  label("REVISIONS", tx + 12, 560, 8, bold);
  for (let i = 0; i <= s.revision; i++)
    label(`R${i}    ${["First submission", "Partition moved, reviewer comments addressed", "Opening adjusted to suit site", "Site query incorporated"][i] ?? "Revised"}`, tx + 12, 544 - i * 14, 7.2);
  row(300, "DISCIPLINE", { ARC: "Architecture", STR: "Structural", MEP: "MEP services" }[s.discipline]);
  row(258, "LOCATION", `Tower ${s.tower}, ${s.floor}`);
  row(204, "DRAWING TITLE", s.title, 12);
  row(150, "DRAWING NUMBER", s.number, 13);
  row(92, "REVISION", `R${s.revision}`, 24);
  label("DEMO - NOT FOR CONSTRUCTION", tx + 12, 52, 9.5, bold, red);
  return doc.save();
}

type Label = (t: string, x: number, y: number, size?: number) => void;
function drawStructure(page: PDFPage, xs: number[], ys: number[], rev: number, label: Label) {
  xs.forEach((x, i) =>
    ys.forEach((y, j) => {
      page.drawRectangle({ x: x - 7, y: y - 10, width: 14, height: 20, color: black });
      if (j < ys.length - 1) page.drawLine({ start: { x: x - 3, y }, end: { x: x - 3, y: ys[j + 1]! }, thickness: 0.8, color: black });
      if (i < xs.length - 1) {
        for (const o of [-4, 4]) page.drawLine({ start: { x, y: y + o }, end: { x: xs[i + 1]!, y: y + o }, thickness: 0.8, color: black });
        label(`B${i * 4 + j + 1} 230x${rev ? 525 : 450}`, (x + xs[i + 1]!) / 2 - 20, y + 8, 6.5);
      }
      label(`C${i * 4 + j + 1}`, x + 10, y + 12, 6.5);
    }),
  );
  for (let i = 0; i < xs.length - 1; i++)
    for (let j = 0; j < ys.length - 1; j++) label(`S${i + j * 5 + 1}  150 THK`, xs[i]! + 34, ys[j]! + 82, 8);
}
function drawServices(page: PDFPage, service: string, xs: number[], ys: number[], corridor: number, r: () => number, rev: number, label: Label) {
  const run = (x1: number, y1: number, x2: number, y2: number, t = 1.3, dash?: number[]) =>
    page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: t, color: black, dashArray: dash });
  const main = corridor + 24 + rev * 7;
  run(xs[0]!, main, xs.at(-1)!, main, service === "ME" ? 5 : 1.8, service === "PL" ? [8, 3] : undefined);
  for (let i = 0; i < xs.length - 1; i++) {
    const x = xs[i]! + 40 + r() * 30;
    for (const [from, to] of [[main, ys[0]! + 50 + r() * 40], [main, ys.at(-1)! - 50 - r() * 30]] as const) {
      run(x, from, x, to, service === "ME" ? 3 : 1, service === "PL" ? [8, 3] : undefined);
      if (service === "EL") {
        page.drawCircle({ x, y: to, size: 7, borderWidth: 1.1, borderColor: black });
        run(x - 5, to - 5, x + 5, to + 5, 0.9);
        run(x - 5, to + 5, x + 5, to - 5, 0.9);
      } else if (service === "PL") page.drawCircle({ x, y: to, size: 5, color: black });
      else page.drawRectangle({ x: x - 12, y: to - 12, width: 24, height: 24, borderWidth: 1.2, borderColor: black });
      label({ EL: "L" + (i + 1), PL: "110 DIA", ME: "300x300" }[service] ?? "", x + 14, to - 3, 6.5);
    }
  }
  label({ EL: "CABLE TRAY 150 W", PL: "MAIN LINE 160 DIA", ME: "SUPPLY DUCT 600x300" }[service] ?? "", xs[2]!, main + 10, 7);
}
