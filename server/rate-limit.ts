import { lt, sql } from "drizzle-orm";
import { db, rateLimits } from "@/server/db";
import { AppError } from "@/server/errors";

/** Fixed-window counter in PostgreSQL, so limits hold across serverless instances. */
export async function rateLimit(bucket: string, subject: string, max: number, windowSec: number) {
  const win = Math.floor(Date.now() / 1000 / windowSec);
  const [row] = await db
    .insert(rateLimits)
    .values({ key: `${bucket}:${subject}:${win}`, expiresAt: new Date((win + 1) * windowSec * 1000) })
    .onConflictDoUpdate({ target: rateLimits.key, set: { count: sql`${rateLimits.count} + 1` } })
    .returning({ count: rateLimits.count });
  if (row && row.count > max) throw new AppError("Too many requests. Wait a moment and try again.", 429, "rate_limited");
}
export const clearExpiredLimits = () => db.delete(rateLimits).where(lt(rateLimits.expiresAt, new Date()));
export const clientIp = (h: Headers) => h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
