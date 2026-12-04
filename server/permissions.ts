import { type SQL, sql } from "drizzle-orm";
import { workItems } from "@/server/db";
import type { Actor } from "@/server/auth/session";
import { DISCIPLINE_ROLE, type Discipline, type Role } from "@/lib/domain";

// Who can see what. docs/PERMISSIONS_MATRIX.md describes the same rules in words.
// Every list, search, report, dashboard and AI tool goes through visibleItems(); there is no second path.

export const ownDiscipline = (role: Role): Discipline | null =>
  role === "structural" ? "STR" : role === "mep" ? "MEP" : null;
export const seesWholeProject = (role: Role) => role === "pm" || role === "architect";

/** SQL condition on work_items for rows this person may know about. */
export function visibleItems(a: Actor): SQL {
  const inProject = sql`${workItems.projectId} = ${a.projectId} and ${workItems.orgId} = ${a.orgId}`;
  if (seesWholeProject(a.role)) return sql`(${inProject})`;
  if (a.role === "contractor")
    return sql`(${inProject} and (
      exists (select 1 from transmittal_items ti join transmittal_recipients tr on tr.transmittal_id = ti.transmittal_id
              where ti.work_item_id = ${workItems.id} and tr.user_id = ${a.userId})
      or (${workItems.template} = 'site_task' and ${workItems.assigneeId} = ${a.userId})))`;
  const d = ownDiscipline(a.role);
  return sql`(${inProject} and (
    ${workItems.discipline} = ${d}
    or ${workItems.assigneeId} = ${a.userId} or ${workItems.ownerId} = ${a.userId} or ${workItems.reviewerId} = ${a.userId}
    or exists (select 1 from handoffs h where h.work_item_id = ${workItems.id} and h.to_id = ${a.userId}
               and h.kind = 'reference' and h.cancelled_at is null)
    or exists (select 1 from work_item_dependencies wd join work_items mine on mine.id = wd.work_item_id
               where wd.depends_on_id = ${workItems.id} and (mine.discipline = ${d} or mine.assignee_id = ${a.userId}))))`;
}

type ItemRef = { discipline: Discipline; assigneeId: string | null; reviewerId: string | null; ownerId: string | null };
/** May see drafts, review comments and the full revision history, not only released or shared revisions. */
export function seesInternals(a: Actor, i: ItemRef): boolean {
  if (seesWholeProject(a.role)) return true;
  if (a.role === "contractor") return false;
  return DISCIPLINE_ROLE[i.discipline] === a.role || [i.assigneeId, i.reviewerId, i.ownerId].includes(a.userId);
}

type RevRef = { id: string; lockedAt: Date | null };
export function revisionVisible(
  a: Actor,
  item: ItemRef,
  rev: RevRef,
  grants: { shared: Set<string>; transmitted: Set<string> },
): boolean {
  if (a.role === "contractor") return grants.transmitted.has(rev.id);
  return seesInternals(a, item) || rev.lockedAt !== null || grants.shared.has(rev.id);
}
