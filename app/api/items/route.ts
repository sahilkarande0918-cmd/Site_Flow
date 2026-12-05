import { and, asc, sql } from "drizzle-orm";
import { route } from "@/server/api";
import { workItems } from "@/server/db";
import { createInput, createItems } from "@/server/items";
import { visibleItems } from "@/server/permissions";
import { escapeLike, selectItems } from "@/server/register";

/** Short list for pickers: ?q=text, with &released=1 or &issuable=1 to narrow it. */
export const GET = route({ limit: ["lookup", 120, 60] }, async ({ actor, req }) => {
  const p = new URL(req.url).searchParams;
  const like = `%${escapeLike((p.get("q") ?? "").slice(0, 80))}%`;
  const rows = await selectItems(
    actor,
    and(
      visibleItems(actor),
      sql`(coalesce(${workItems.drawingNumber}, '') || ' ' || ${workItems.code} || ' ' || ${workItems.title}) ilike ${like}`,
      p.has("released") ? sql`${workItems.releasedRevisionId} is not null` : undefined,
      p.has("issuable")
        ? sql`(${workItems.status} = 'awaiting_issue' or (${workItems.status} in ('issued','execution','completed') and ${workItems.releasedRevisionId} is not null))`
        : undefined,
    )!,
    [sql`(${workItems.status} = 'awaiting_issue') desc`, asc(workItems.code)],
    12,
  );
  return rows.map((r) => ({ id: r.id, label: r.label, title: r.title, status: r.status }));
});
export const POST = route({ body: createInput, roles: ["pm"] }, ({ actor, body }) => createItems(actor, body));
