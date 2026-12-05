import { type AnyColumn, and, asc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { db, workItems } from "@/server/db";
import type { Actor } from "@/server/auth/session";
import { ownDiscipline, visibleItems } from "@/server/permissions";
import { nextAction } from "@/server/workflow-rules";
import { CLOSED, DISCIPLINES, IN_REVIEW, OPEN_DESIGN, PRIORITIES, type Status, STATUSES } from "@/lib/domain";
import { todayIn } from "@/lib/time";

// --- Derived flags. Never stored, so they cannot disagree with the item's status. ---

const list = (s: readonly string[]) => sql.join(s.map((x) => sql`${x}`), sql`, `);
export const isOpenDesign = sql`${workItems.status} in (${list(OPEN_DESIGN)})`;
export const isInReview = sql`${workItems.status} in (${list(IN_REVIEW)})`;
export const overdueSql = (today: string) => sql<boolean>`(${workItems.dueDate} < ${today} and ${isOpenDesign})`;
/** Waiting for another drawing that is neither released nor shared for design. */
// Written as work_items.id on purpose: inside a one-table select the query builder shortens ${workItems.id} to "id",
// which a subquery with its own id column would then misread.
export const blockedSql = sql<boolean>`(${workItems.status} in ('awaiting_ack','assigned','in_progress','waiting_info') and exists (
  select 1 from work_item_dependencies d join work_items u on u.id = d.depends_on_id
  where d.work_item_id = ${workItems}.id and ${unreleased(sql`u`)}))`;
export function unreleased(alias: SQL) {
  return sql`(${alias}.released_revision_id is null and ${alias}.shared_for_design_at is null
    and ${alias}.status not in ('final_locked','awaiting_issue','issued','execution','completed','cancelled'))`;
}
export const unackSql = (slaHours: number) =>
  sql<boolean>`(${workItems.status} = 'awaiting_ack' and ${workItems.ownerSince} < now() - make_interval(hours => ${slaHours}))`;

// --- Filters shared by the register, exports and saved views ---

const csv = <T extends string>(values: readonly T[]) =>
  z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").filter((x): x is T => (values as readonly string[]).includes(x)) : []))
    .catch([]);
const text = z.string().trim().max(100).optional().catch(undefined);
export const SORTS = ["due", "waiting", "number", "updated", "priority", "status"] as const;
export const registerQuery = z.object({
  q: text,
  discipline: csv(DISCIPLINES),
  service: z.enum(["EL", "PL", "ME"]).optional().catch(undefined),
  status: csv(STATUSES),
  priority: csv(PRIORITIES),
  owner: z.union([z.uuid(), z.literal("me")]).optional().catch(undefined),
  floor: text,
  tower: text,
  pkg: z.uuid().optional().catch(undefined),
  flag: z.enum(["overdue", "blocked", "unacknowledged", "review", "open", "site", "corrections"]).optional().catch(undefined),
  sort: z.enum(SORTS).catch("due"),
  dir: z.enum(["asc", "desc"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).catch(1),
  size: z.coerce.number().int().min(5).max(100).catch(25),
});
export type RegisterQuery = z.infer<typeof registerQuery>;

/** The status site people see: a drawing being revised is still simply "issued". */
const siteStatus = sql<Status>`case when ${workItems.template} = 'site_task' or ${workItems.status} in ('issued','execution','completed') then ${workItems.status} else 'issued' end`;
/** Filters must not let a contractor probe for internal design states. */
const siteOnly = (q: RegisterQuery): RegisterQuery => ({
  ...q,
  flag: q.flag === "site" || q.flag === "open" ? q.flag : undefined,
  sort: q.sort === "number" || q.sort === "updated" ? q.sort : "number",
});

export const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");
export function registerWhere(a: Actor, query: RegisterQuery): SQL {
  const q = a.role === "contractor" ? siteOnly(query) : query;
  const c: (SQL | undefined)[] = [visibleItems(a)];
  if (q.q) {
    const like = `%${escapeLike(q.q)}%`;
    // Filenames carry internal information, so contractors search numbers and titles only.
    const byFile =
      a.role === "contractor"
        ? sql`false`
        : sql`${workItems.id} in (select f.work_item_id from files f where f.project_id = ${a.projectId} and f.name ilike ${like} and f.status = 'ready')`;
    c.push(sql`((coalesce(${workItems.drawingNumber}, '') || ' ' || ${workItems.code} || ' ' || ${workItems.title}) ilike ${like} or ${byFile})`);
  }
  if (q.discipline.length) c.push(inArray(workItems.discipline, q.discipline));
  if (q.service) c.push(eq(workItems.service, q.service));
  if (q.status.length) c.push(a.role === "contractor" ? inArray(siteStatus, q.status) : inArray(workItems.status, q.status));
  if (q.priority.length) c.push(inArray(workItems.priority, q.priority));
  if (q.owner) c.push(eq(workItems.ownerId, q.owner === "me" ? a.userId : q.owner));
  if (q.floor) c.push(eq(workItems.floor, q.floor));
  if (q.tower) c.push(eq(workItems.tower, q.tower));
  if (q.pkg) c.push(eq(workItems.workPackageId, q.pkg));
  const flags: Record<NonNullable<RegisterQuery["flag"]>, SQL> = {
    overdue: overdueSql(todayIn(a.tz)),
    blocked: blockedSql,
    unacknowledged: sql`${workItems.status} = 'awaiting_ack'`,
    review: isInReview,
    open: sql`${workItems.status} not in (${list(CLOSED)})`,
    site: sql`${siteStatus} in ('issued','execution')`,
    corrections: sql`${workItems.status} = 'changes_requested'`,
  };
  if (q.flag) c.push(flags[q.flag]);
  return and(...c)!;
}

function orderBy(q: RegisterQuery): SQL[] {
  const rank = sql`array_position(array['critical','high','normal','low'], ${workItems.priority})`;
  const stage = sql`array_position(array[${list(STATUSES)}]::text[], ${workItems.status})`;
  const [col, natural] = {
    due: [sql`${workItems.dueDate}`, "asc"],
    waiting: [sql`${workItems.ownerSince}`, "asc"], // longest waiting first
    number: [sql`${workItems.drawingNumber}`, "asc"],
    updated: [sql`${workItems.updatedAt}`, "desc"],
    priority: [rank, "asc"],
    status: [stage, "asc"],
  }[q.sort] as [SQL, "asc" | "desc"];
  const dir = q.dir ?? natural;
  // Open work first when sorting by deadline or waiting time: closed items are no longer waiting for anyone.
  const closedLast = q.sort === "due" || q.sort === "waiting" ? [sql`(${isOpenDesign}) desc`] : [];
  return [...closedLast, dir === "asc" ? sql`${col} asc nulls last` : sql`${col} desc nulls last`, asc(workItems.id)];
}

const person = (id: AnyColumn) => sql<string | null>`(select u.name from users u where u.id = ${id})`;
export const itemColumns = (a: Actor) => ({
  id: workItems.id,
  code: workItems.code,
  drawingNumber: workItems.drawingNumber,
  title: workItems.title,
  tower: workItems.tower,
  floor: workItems.floor,
  discipline: workItems.discipline,
  service: workItems.service,
  drawingType: workItems.drawingType,
  template: workItems.template,
  status: workItems.status,
  priority: workItems.priority,
  ownerId: workItems.ownerId,
  owner: person(workItems.ownerId),
  assignee: person(workItems.assigneeId),
  reviewer: person(workItems.reviewerId),
  ownerSince: workItems.ownerSince,
  stageSince: workItems.stageSince,
  submittedAt: workItems.submittedAt,
  approvedAt: workItems.approvedAt,
  createdAt: workItems.createdAt,
  updatedAt: workItems.updatedAt,
  startDate: workItems.startDate,
  dueDate: workItems.dueDate,
  latestRevision: workItems.latestRevision,
  releasedRevision: sql<number | null>`(select r.number from drawing_revisions r where r.id = ${workItems.releasedRevisionId})`,
  released: sql<boolean>`(${workItems.releasedRevisionId} is not null)`,
  executionHold: workItems.executionHold,
  delayReason: workItems.delayReason,
  progress: workItems.progress,
  package: sql<string | null>`(select p.name from work_packages p where p.id = ${workItems.workPackageId})`,
  overdue: overdueSql(todayIn(a.tz)),
  blocked: blockedSql,
  unacknowledged: unackSql(a.settings.ackSlaHours),
});

export type ItemRow = Awaited<ReturnType<typeof selectItems>>[number];
export async function selectItems(a: Actor, where: SQL, order: SQL[], limit: number, offset = 0) {
  const rows = await db
    .select(itemColumns(a))
    .from(workItems)
    .where(where)
    .orderBy(...order)
    .limit(limit)
    .offset(offset);
  return rows.map((r) => redact(a, r)).map((r) => ({ ...r, label: r.drawingNumber ?? r.code, next: nextAction(r) }));
}

/**
 * What the contractor may know about an item. While a new revision is prepared, design stages, owners and draft
 * numbers stay internal: the drawing simply remains issued, with a clear stop if it is on hold.
 */
export function redact<T extends { status: Status; released: boolean; releasedRevision: number | null; latestRevision: number | null; owner: string | null; reviewer: string | null; assignee: string | null; delayReason: string | null; submittedAt: Date | null; template: string; overdue: boolean; blocked: boolean; unacknowledged: boolean; dueDate: string | null }>(a: Actor, r: T): T {
  if (a.role !== "contractor" || r.template === "site_task") return r;
  const site: Status[] = ["issued", "execution", "completed"];
  const changing = !site.includes(r.status);
  return {
    ...r,
    status: changing ? "issued" : r.status,
    latestRevision: r.releasedRevision,
    owner: changing ? null : r.owner,
    reviewer: null,
    assignee: r.assignee,
    delayReason: null,
    submittedAt: null,
    dueDate: null,
    overdue: false,
    blocked: false,
    unacknowledged: false,
  };
}

export async function listRegister(a: Actor, q: RegisterQuery) {
  const where = registerWhere(a, q);
  const [rows, [total]] = await Promise.all([
    selectItems(a, where, orderBy(q), q.size, (q.page - 1) * q.size),
    db.select({ n: sql<number>`count(*)::int` }).from(workItems).where(where),
  ]);
  return { rows, total: total!.n };
}
/** Rows for export and reports: same filters, no paging, with a hard ceiling. */
export const exportRegister = (a: Actor, q: RegisterQuery, max = 5000) =>
  selectItems(a, registerWhere(a, q), orderBy(q), max);

export async function registerFacets(a: Actor) {
  const where = visibleItems(a);
  const d = ownDiscipline(a.role);
  const { rows } = await db.execute<{ towers: string[] | null; floors: string[] | null }>(sql`
    select array_agg(distinct ${workItems.tower}) filter (where ${workItems.tower} <> '') as towers,
           array_agg(distinct ${workItems.floor}) filter (where ${workItems.floor} <> '') as floors
    from ${workItems} where ${where}`);
  const { rows: packages } = await db.execute<{ id: string; name: string; discipline: string }>(
    sql`select id, name, discipline from work_packages where project_id = ${a.projectId} ${d ? sql`and discipline = ${d}` : sql``} order by code`,
  );
  const { rows: people } = await db.execute<{ id: string; name: string; role: string }>(
    sql`select u.id, u.name, m.role from project_members m join users u on u.id = m.user_id where m.project_id = ${a.projectId} and u.active order by m.created_at`,
  );
  return { towers: rows[0]?.towers?.sort() ?? [], floors: rows[0]?.floors?.sort() ?? [], packages, people };
}
export type Facets = Awaited<ReturnType<typeof registerFacets>>;
