import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { db, organisations, projectMembers, projects } from "@/server/db";
import { createDemoWorkspace, deleteDemoWorkspace, touchWorkspace } from "@/server/demo/seed";
import { env } from "@/server/env";
import { forbidden } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import type { Role } from "@/lib/domain";
import { type Actor, readSession, SESSION_COOKIE, setSessionCookie, signSession } from "./session";

/** Remembers which demo workspace belongs to this browser, so logging out and in again keeps its data. */
const WORKSPACE_COOKIE = "sf_workspace";
async function remember(o: string, p: string) {
  (await cookies()).set(WORKSPACE_COOKIE, signSession({ o, u: "", p }), {
    httpOnly: true,
    sameSite: "lax",
    secure: env.APP_URL.startsWith("https://"),
    path: "/",
    maxAge: 7 * 24 * 3600,
  });
}

/** Signs in as one of the five demo people, in this visitor's own copy of the project. */
export async function enterDemo(role: Role, ip: string) {
  const jar = await cookies();
  const s = readSession(jar.get(SESSION_COOKIE)?.value) ?? readSession(jar.get(WORKSPACE_COOKIE)?.value);
  const find = (o: string, p: string) =>
    db
      .select({ userId: projectMembers.userId })
      .from(projectMembers)
      .innerJoin(organisations, and(eq(organisations.id, projectMembers.orgId), eq(organisations.isDemo, true)))
      .where(and(eq(projectMembers.orgId, o), eq(projectMembers.projectId, p), eq(projectMembers.role, role)))
      .orderBy(projectMembers.createdAt)
      .limit(1);
  if (s) {
    let project = s.p;
    let [m] = await find(s.o, project);
    if (!m) {
      // This person is not on the project being viewed: use the main one.
      const [main] = await db
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.orgId, s.o), eq(projects.code, "SKY")));
      if (main) {
        project = main.id;
        [m] = await find(s.o, project);
      }
    }
    if (m) {
      await setSessionCookie({ o: s.o, u: m.userId, p: project });
      await remember(s.o, project);
      await touchWorkspace(s.o);
      return;
    }
  }
  await rateLimit("workspace", ip, env.DEMO_WORKSPACES_PER_HOUR, 3600);
  const w = await createDemoWorkspace();
  await setSessionCookie({ o: w.orgId, u: w.people[role], p: w.projectId });
  await remember(w.orgId, w.projectId);
}

/** Replaces this visitor's workspace with a fresh one. Other workspaces and real organisations are out of reach. */
export async function resetDemo(a: Actor) {
  if (!env.DEMO_MODE) throw forbidden();
  const w = await createDemoWorkspace();
  await setSessionCookie({ o: w.orgId, u: w.people[a.role], p: w.projectId });
  await remember(w.orgId, w.projectId);
  await deleteDemoWorkspace(a.orgId);
}
