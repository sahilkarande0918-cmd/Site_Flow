import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { route } from "@/server/api";
import { db, savedViews } from "@/server/db";

const view = z.object({ name: z.string().trim().min(1, "Name the view").max(60), query: z.string().max(1000) });
export const POST = route({ body: view }, async ({ actor, body }) => {
  const [v] = await db
    .insert(savedViews)
    .values({ ...body, projectId: actor.projectId, userId: actor.userId })
    .onConflictDoUpdate({
      target: [savedViews.userId, savedViews.projectId, savedViews.name],
      set: { query: body.query },
    })
    .returning();
  return { id: v!.id };
});
export const DELETE = route({ body: z.object({ id: z.uuid() }) }, async ({ actor, body }) => {
  await db.delete(savedViews).where(and(eq(savedViews.id, body.id), eq(savedViews.userId, actor.userId)));
});
