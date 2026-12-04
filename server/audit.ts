import { auditEvents, type Tx } from "@/server/db";
import type { Actor } from "@/server/auth/session";

type Entry = Omit<typeof auditEvents.$inferInsert, "orgId" | "projectId" | "actorId">;
/** Append one history row in the caller's transaction, so the change and its record commit together. */
export async function audit(tx: Tx, a: Pick<Actor, "orgId" | "projectId"> & { userId: string | null }, e: Entry) {
  await tx.insert(auditEvents).values({ orgId: a.orgId, projectId: a.projectId, actorId: a.userId, ...e });
}
