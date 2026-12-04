// Instants are stored in UTC. Due dates are plain YYYY-MM-DD in the project's timezone.
const DAY = 86_400_000;

export function todayIn(tz: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date + "T00:00:00Z") + days * DAY).toISOString().slice(0, 10);
}
export function diffDays(a: string, b: string): number {
  return Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / DAY);
}
export function weekdayOf(date: string): number {
  return new Date(date + "T00:00:00Z").getUTCDay();
}
function tzOffsetMs(tz: string, at: Date): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(at)
      .map((x) => [x.type, Number(x.value)]),
  ) as Record<string, number>;
  return (
    Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(at.getTime() / 1000) * 1000
  );
}
/** Local wall-clock time in a timezone to a UTC instant. */
export function zoned(date: string, time: string, tz: string): Date {
  const guess = new Date(`${date}T${time.length === 5 ? time + ":00" : time}Z`);
  return new Date(guess.getTime() - tzOffsetMs(tz, guess));
}
export function hourIn(tz: string, now = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(now));
}
export function nextWorkingDay(date: string, workingDays: number[], holidays: string[]): string {
  let d = date;
  for (let i = 0; i < 31; i++) {
    if (workingDays.includes(weekdayOf(d)) && !holidays.includes(d)) return d;
    d = addDays(d, 1);
  }
  return date;
}
export function inQuietHours(q: { start: number; end: number } | null, hour: number): boolean {
  if (!q || q.start === q.end) return false;
  return q.start < q.end ? hour >= q.start && hour < q.end : hour >= q.start || hour < q.end;
}

const isPlain = (d: string | Date): d is string => typeof d === "string" && d.length === 10;
function fmt(d: string | Date | null | undefined, tz: string, o: Intl.DateTimeFormatOptions): string {
  if (!d) return "—";
  const plain = isPlain(d);
  return new Intl.DateTimeFormat("en-IN", { timeZone: plain ? "UTC" : tz, ...o }).format(
    new Date(plain ? d + "T00:00:00Z" : d),
  );
}
export const fmtDate = (d: string | Date | null | undefined, tz = "Asia/Kolkata") =>
  fmt(d, tz, { day: "2-digit", month: "short", year: "numeric" });
export const fmtDay = (d: string | Date | null | undefined, tz = "Asia/Kolkata") =>
  fmt(d, tz, { weekday: "short", day: "numeric", month: "short" });
export const fmtDateTime = (d: string | Date | null | undefined, tz = "Asia/Kolkata") =>
  fmt(d, tz, { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });

export function plural(n: number, word: string, many = word + "s"): string {
  return `${n} ${n === 1 ? word : many}`;
}
export function fmtDuration(ms: number): string {
  const h = Math.max(0, ms) / 3_600_000;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 36) return `${Math.round(h)} h`;
  return plural(Math.round(h / 24), "day");
}
export function since(d: string | Date, now = new Date()): string {
  return fmtDuration(now.getTime() - new Date(d).getTime());
}
export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}
/** "Due in 3 days", "Due today", "4 days overdue" */
export function dueText(due: string | null, today: string): string {
  if (!due) return "No deadline";
  const d = diffDays(due, today);
  if (d === 0) return "Due today";
  return d > 0 ? `Due in ${plural(d, "day")}` : `${plural(-d, "day")} overdue`;
}
