import { PDFDocument, type PDFFont, type PDFImage, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import { fit, INK, LINE, MUTED, pdfSafe, SAND } from "./controlled";

// A small flowing-document writer shared by reports, transmittals and minutes of meeting.

export type Stat = { label: string; value: string };
export type Column = { label: string; w: number; right?: boolean };
export type Cell = string | number | null | undefined;
type Meta = { title: string; subtitle: string; org: string; logo: string | null; footer: string; landscape?: boolean };

const SAND_SOFT = rgb(0.97, 0.955, 0.93);

export class Doc {
  private page!: PDFPage;
  private y = 0;
  private readonly W: number;
  private readonly H: number;
  readonly M = 40;
  private constructor(
    private pdf: PDFDocument,
    private font: PDFFont,
    private bold: PDFFont,
    private logo: PDFImage | null,
    private meta: Meta,
  ) {
    [this.W, this.H] = meta.landscape ? [841.89, 595.28] : [595.28, 841.89];
    this.newPage(true);
  }
  static async create(meta: Meta): Promise<Doc> {
    const pdf = await PDFDocument.create();
    pdf.setTitle(pdfSafe(meta.title));
    pdf.setAuthor(pdfSafe(meta.org));
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    let logo: PDFImage | null = null;
    const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(meta.logo ?? "");
    if (m) logo = await (m[1] === "png" ? pdf.embedPng(m[2]!) : pdf.embedJpg(m[2]!)).catch(() => null);
    return new Doc(pdf, font, bold, logo, meta);
  }
  get width() {
    return this.W - 2 * this.M;
  }
  private newPage(first = false) {
    this.page = this.pdf.addPage([this.W, this.H]);
    this.y = this.H - this.M;
    if (!first) {
      this.text(this.meta.title, { size: 8, color: MUTED, gap: 14 });
      return;
    }
    let x = this.M;
    if (this.logo) {
      const s = Math.min(120 / this.logo.width, 30 / this.logo.height);
      this.page.drawImage(this.logo, { x, y: this.y - 24, width: this.logo.width * s, height: this.logo.height * s });
      x += this.logo.width * s + 12;
    }
    this.page.drawText(fit(this.meta.org, this.bold, 10, 260), { x, y: this.y - 14, size: 10, font: this.bold, color: INK });
    const mark = "SiteFlow";
    this.page.drawText(mark, { x: this.W - this.M - this.bold.widthOfTextAtSize(mark, 10), y: this.y - 14, size: 10, font: this.bold, color: MUTED });
    this.y -= 44;
    this.page.drawText(fit(this.meta.title, this.bold, 21, this.width), { x: this.M, y: this.y - 18, size: 21, font: this.bold, color: INK });
    this.y -= 34;
    this.text(this.meta.subtitle, { size: 9.5, color: MUTED, gap: 10 });
    this.page.drawRectangle({ x: this.M, y: this.y, width: this.width * 0.62, height: 4, color: INK });
    this.page.drawRectangle({ x: this.M + this.width * 0.62, y: this.y, width: this.width * 0.14, height: 4, color: SAND });
    this.page.drawRectangle({ x: this.M + this.width * 0.76, y: this.y, width: this.width * 0.24, height: 4, color: LINE });
    this.y -= 20;
  }
  private room(h: number) {
    if (this.y - h < this.M + 18) this.newPage();
  }
  private wrap(t: string, f: PDFFont, size: number, w: number): string[] {
    const out: string[] = [];
    for (const para of t.split("\n")) {
      let line = "";
      for (const raw of pdfSafe(para).split(" ")) {
        // Drawing numbers are longer than narrow columns, so they may break after a hyphen.
        for (const word of f.widthOfTextAtSize(raw, size) > w ? (raw.match(/[^-]+-?|-/g) ?? [raw]).flatMap((p) => chop(p, f, size, w)) : [raw + " "]) {
          if (line && f.widthOfTextAtSize((line + word).trimEnd(), size) > w) {
            out.push(line.trimEnd());
            line = "";
          }
          line += word;
        }
        if (!line.endsWith(" ")) line += " ";
      }
      out.push(line.trimEnd());
    }
    return out;
  }
  text(t: string, o: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; gap?: number; indent?: number } = {}) {
    const size = o.size ?? 9.5;
    const f = o.bold ? this.bold : this.font;
    for (const line of this.wrap(t, f, size, this.width - (o.indent ?? 0))) {
      this.room(size * 1.4);
      this.page.drawText(line, { x: this.M + (o.indent ?? 0), y: this.y - size, size, font: f, color: o.color ?? INK });
      this.y -= size * 1.4;
    }
    this.y -= o.gap ?? 4;
  }
  heading(t: string) {
    this.room(60); // keep a heading with what follows
    this.y -= 8;
    this.text(t, { size: 12.5, bold: true, gap: 4 });
  }
  bullet(t: string) {
    this.room(14);
    this.page.drawCircle({ x: this.M + 3, y: this.y - 6.4, size: 1.4, color: INK });
    this.text(t, { indent: 12, gap: 1 });
  }
  stats(list: Stat[]) {
    const per = Math.min(list.length, this.meta.landscape ? 6 : 4);
    const gap = 8;
    const w = (this.width - gap * (per - 1)) / per;
    for (let i = 0; i < list.length; i += per) {
      this.room(52);
      list.slice(i, i + per).forEach((s, j) => {
        const x = this.M + j * (w + gap);
        this.page.drawRectangle({ x, y: this.y - 46, width: w, height: 46, color: SAND_SOFT });
        this.page.drawText(fit(s.label, this.font, 8, w - 18), { x: x + 9, y: this.y - 15, size: 8, font: this.font, color: MUTED });
        this.page.drawText(fit(s.value, this.bold, 16, w - 18), { x: x + 9, y: this.y - 36, size: 16, font: this.bold, color: INK });
      });
      this.y -= 46 + gap;
    }
    this.y -= 6;
  }
  bars(title: string, list: { label: string; value: number }[]) {
    if (!list.length) return;
    this.heading(title);
    const max = Math.max(1, ...list.map((b) => b.value));
    const x = this.M + 150;
    const w = this.width - 200;
    for (const b of list) {
      this.room(16);
      this.page.drawText(fit(b.label, this.font, 9, 142), { x: this.M, y: this.y - 10, size: 9, font: this.font, color: INK });
      this.page.drawRectangle({ x, y: this.y - 10.5, width: w, height: 7, color: LINE });
      if (b.value) this.page.drawRectangle({ x, y: this.y - 10.5, width: (w * b.value) / max, height: 7, color: INK });
      this.page.drawText(String(Math.round(b.value * 10) / 10), { x: x + w + 8, y: this.y - 10, size: 9, font: this.bold, color: INK });
      this.y -= 16;
    }
    this.y -= 6;
  }
  table(cols: Column[], rows: Cell[][], empty = "Nothing to show.") {
    const size = 8.2;
    const total = cols.reduce((a, c) => a + c.w, 0);
    const ws = cols.map((c) => (c.w / total) * this.width);
    const header = () => {
      this.page.drawRectangle({ x: this.M, y: this.y - 17, width: this.width, height: 17, color: INK });
      let x = this.M;
      cols.forEach((c, i) => {
        const t = fit(c.label, this.bold, 7.8, ws[i]! - 10);
        const dx = c.right ? ws[i]! - 5 - this.bold.widthOfTextAtSize(t, 7.8) : 5;
        this.page.drawText(t, { x: x + dx, y: this.y - 11.5, size: 7.8, font: this.bold, color: rgb(1, 1, 1) });
        x += ws[i]!;
      });
      this.y -= 17;
    };
    if (!rows.length) return this.text(empty, { color: MUTED, gap: 10 });
    this.room(50);
    header();
    for (const r of rows) {
      const cells = cols.map((_, i) => this.wrap(r[i] == null ? "" : String(r[i]), this.font, size, ws[i]! - 10).slice(0, 6));
      const h = Math.max(...cells.map((c) => c.length)) * size * 1.32 + 7;
      if (this.y - h < this.M + 18) {
        this.newPage();
        header();
      }
      let x = this.M;
      cells.forEach((lines, i) => {
        lines.forEach((l, k) => {
          const dx = cols[i]!.right ? ws[i]! - 5 - this.font.widthOfTextAtSize(l, size) : 5;
          this.page.drawText(l, { x: x + dx, y: this.y - 4 - size - k * size * 1.32, size, font: this.font, color: INK });
        });
        x += ws[i]!;
      });
      this.y -= h;
      this.page.drawLine({ start: { x: this.M, y: this.y }, end: { x: this.W - this.M, y: this.y }, thickness: 0.5, color: LINE });
    }
    this.y -= 12;
  }
  async image(png: Uint8Array, size: number, caption: string) {
    const img = await this.pdf.embedPng(png);
    this.room(size + 8);
    this.page.drawImage(img, { x: this.M, y: this.y - size, width: size, height: size });
    const lines = this.wrap(caption, this.font, 8.5, this.width - size - 16);
    lines.forEach((l, i) => this.page.drawText(l, { x: this.M + size + 14, y: this.y - 14 - i * 12, size: 8.5, font: this.font, color: MUTED }));
    this.y -= size + 10;
  }
  async save(): Promise<Uint8Array> {
    const pages = this.pdf.getPages();
    pages.forEach((p, i) => {
      p.drawText(fit(this.meta.footer, this.font, 7.5, this.width - 70), { x: this.M, y: 24, size: 7.5, font: this.font, color: MUTED });
      const n = `Page ${i + 1} of ${pages.length}`;
      p.drawText(n, { x: this.W - this.M - this.font.widthOfTextAtSize(n, 7.5), y: 24, size: 7.5, font: this.font, color: MUTED });
    });
    return this.pdf.save();
  }
}
function chop(s: string, f: PDFFont, size: number, w: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const c of s) {
    if (cur && f.widthOfTextAtSize(cur + c, size) > w) {
      out.push(cur);
      cur = "";
    }
    cur += c;
  }
  return [...out, cur];
}
