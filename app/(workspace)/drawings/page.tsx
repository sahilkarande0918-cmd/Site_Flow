import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { Register } from "@/components/register/register";
import { db, savedViews } from "@/server/db";
import { flat, pageActor, type Search } from "@/server/page";
import { listRegister, registerFacets, registerQuery } from "@/server/register";
import { todayIn } from "@/lib/time";

export const metadata: Metadata = { title: "Drawings" };
export default async function Drawings({ searchParams }: { searchParams: Search }) {
  const a = await pageActor();
  const params = await flat(searchParams);
  const query = registerQuery.parse(params);
  const [{ rows, total }, facets, views] = await Promise.all([
    listRegister(a, query),
    registerFacets(a),
    db
      .select({ id: savedViews.id, name: savedViews.name, query: savedViews.query })
      .from(savedViews)
      .where(and(eq(savedViews.userId, a.userId), eq(savedViews.projectId, a.projectId)))
      .orderBy(savedViews.name),
  ]);
  const { new: openNew, ...rest } = params;
  return <Register rows={rows} total={total} query={query} params={rest} facets={facets} views={views} role={a.role} today={todayIn(a.tz)} openNew={a.role === "pm" && !!openNew} />;
}
