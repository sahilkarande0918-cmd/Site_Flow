import { and, eq, inArray } from "drizzle-orm";
import { notifications, projectMembers, type Tx, users } from "@/server/db";
import type { NotificationGroup, Role } from "@/lib/domain";

type Note = {
  projectId: string;
  to: (string | null | undefined)[];
  group: NotificationGroup;
  type: string;
  title: string;
  body?: string;
  link: string;
  workItemId?: string | null;
  /** Same person + same key = stored once. */
  key: string;
  automated?: boolean;
};

/** Writes in-app notifications inside the caller's transaction and marks them for email. Returns how many were new. */
export async function notify(tx: Tx, n: Note): Promise<number> {
  const ids = [...new Set(n.to.filter((x): x is string => !!x))];
  if (!ids.length) return 0;
  const people = await tx.select({ id: users.id, prefs: users.prefs }).from(users).where(inArray(users.id, ids));
  const values = people.map((p) => ({
    projectId: n.projectId,
    userId: p.id,
    group: n.group,
    type: n.type,
    title: n.title,
    body: n.body ?? "",
    link: n.link,
    workItemId: n.workItemId ?? null,
    dedupeKey: n.key,
    automated: n.automated ?? false,
    emailState:
      p.prefs.email === "off" || p.prefs.muted.includes(n.group)
        ? ("none" as const)
        : p.prefs.email === "digest"
          ? ("digest" as const)
          : ("pending" as const),
  }));
  if (!values.length) return 0;
  return (await tx.insert(notifications).values(values).onConflictDoNothing().returning({ id: notifications.id })).length;
}

export async function membersByRole(tx: Tx, projectId: string, ...roles: Role[]): Promise<string[]> {
  const rows = await tx
    .select({ id: projectMembers.userId })
    .from(projectMembers)
    .innerJoin(users, and(eq(users.id, projectMembers.userId), eq(users.active, true)))
    .where(and(eq(projectMembers.projectId, projectId), inArray(projectMembers.role, roles)))
    .orderBy(projectMembers.createdAt, projectMembers.userId);
  return rows.map((r) => r.id);
}
