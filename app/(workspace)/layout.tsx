import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Shell } from "@/components/shell/shell";
import { aiStatus } from "@/server/ai/provider";
import { currentActor } from "@/server/auth/session";
import { db, projectMembers, projects } from "@/server/db";
import { DEMO_PEOPLE, touchWorkspace } from "@/server/demo/seed";
import { env } from "@/server/env";

export const dynamic = "force-dynamic";
export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const a = await currentActor();
  if (!a) {
    const path = (await headers()).get("x-path");
    redirect(path ? `/login?next=${encodeURIComponent(path)}` : "/login");
  }
  const mine = await db
    .select({ id: projects.id, name: projects.name, location: projects.location })
    .from(projectMembers)
    .innerJoin(projects, eq(projects.id, projectMembers.projectId))
    .where(and(eq(projectMembers.userId, a.userId), eq(projects.orgId, a.orgId)))
    .orderBy(projects.createdAt, projects.name);
  if (env.DEMO_MODE) await touchWorkspace(a.orgId);
  return (
    <Shell
      me={{ id: a.userId, name: a.name, role: a.role, email: a.email }}
      project={{ id: a.projectId, name: a.projectName }}
      projects={mine}
      logo={a.orgLogo}
      demo={env.DEMO_MODE ? DEMO_PEOPLE.map(({ name, role }) => ({ name, role })) : null}
      aiReady={aiStatus().ready}
    >
      {children}
    </Shell>
  );
}
