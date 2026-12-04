import { DISCIPLINES, type Discipline, type Service } from "./domain";

export type ParsedName = {
  drawingNumber: string;
  revision: number | null;
  discipline: Discipline | null;
  service: Service | null;
  floor: string | null;
  tower: string | null;
};

// The marker must follow a separator, so the R in STR-0018 is not a revision.
const REV = /[\s_\-.([]+(?:rev(?:ision)?|r)[\s._-]*0*(\d{1,2})[\])]?(?=$|[\s_\-.(])/i;

/** Reads a drawing number, revision and place from a filename such as SKY-T1-L02-MEP-EL-0042-R03.pdf. */
export function parseFilename(name: string): ParsedName {
  const stem = name.replace(/^.*[\\/]/, "").replace(/\.[A-Za-z0-9]{2,5}$/, "");
  const m = REV.exec(stem);
  const base = (m ? stem.slice(0, m.index) : stem)
    .replace(/[\s_-]*(final|copy|issued|draft|\(\d+\))$/i, "")
    .replace(/[\s_]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const parts = base.toUpperCase().split("-");
  const discipline = DISCIPLINES.find((d) => parts.includes(d)) ?? (parts.includes("AR") ? "ARC" : parts.includes("ST") ? "STR" : null);
  const at = parts.indexOf("MEP");
  const service = at >= 0 ? ((["EL", "PL", "ME"] as const).find((s) => parts[at + 1] === s) ?? null) : null;
  return {
    drawingNumber: base,
    revision: m ? Number(m[1]) : null,
    discipline,
    service,
    floor: parts.find((p) => /^(L|F)\d{1,2}$|^B\d$|^(GF|RF|TF)$/.test(p)) ?? null,
    tower: parts.find((p) => /^T\d{1,2}$/.test(p)) ?? null,
  };
}

/** Drawing numbers are compared without separators or letter case: "sky t1_l02" equals "SKY-T1-L02". */
export const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** "R2", "Rev 02", "2" to 2. Null when it is not a revision number. */
export function parseRevision(v: string): number | null {
  const m = /^(?:rev(?:ision)?|r)?[\s._-]*(\d{1,2})$/i.exec(v.trim());
  return m ? Number(m[1]) : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** Day-first dates as written in India, ISO dates and "12 Dec 2026". Returns YYYY-MM-DD, or null when not a real date. */
export function parseDate(v: string): string | null {
  const s = v.trim();
  let y = 0;
  let mo = 0;
  let d = 0;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = /^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2,4})$/.exec(s))) [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = /^(\d{1,2})[\s\-/]([A-Za-z]{3})[a-z]*[\s\-/,]+(\d{2,4})$/.exec(s))) [d, mo, y] = [Number(m[1]), MONTHS.indexOf(m[2]!.toLowerCase()) + 1, Number(m[3])];
  else return null;
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d && y >= 2000 && y < 2100 ? t.toISOString().slice(0, 10) : null;
}
