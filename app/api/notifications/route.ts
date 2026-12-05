import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { route } from "@/server/api";
import { db, notifications, users } from "@/server/db";
import { prefsInput } from "@/server/settings";

/** Polled once a minute by the header: the unread count and the newest few. */
export const GET = route({ limit: ["poll", 60, 60] }, async ({ actor }) => {
  const mine = and(eq(notifications.userId, actor.userId), eq(notifications.projectId, actor.projectId));
  const [[c], latest] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(mine, isNull(notifications.readAt))),
    db
      .select({
        id: notifications.id,
        title: notifications.title,
        body: notifications.body,
        link: notifications.link,
        readAt: notifications.readAt,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .where(mine)
      .orderBy(desc(notifications.createdAt))
      .limit(7),
  ]);
  return { unread: c!.n, latest };
});

const mark = z.object({
  ids: z.union([z.literal("all"), z.array(z.uuid()).min(1).max(100)]),
  read: z.boolean().default(true),
});
export const POST = route({ body: mark }, async ({ actor, body }) => {
  await db
    .update(notifications)
    .set({ readAt: body.read ? new Date() : null })
    .where(
      and(
        eq(notifications.userId, actor.userId),
        eq(notifications.projectId, actor.projectId),
        body.ids === "all" ? isNull(notifications.readAt) : inArray(notifications.id, body.ids),
      ),
    );
});
export const PUT = route({ body: prefsInput }, async ({ actor, body }) => {
  await db.update(users).set({ prefs: body }).where(eq(users.id, actor.userId));
});
