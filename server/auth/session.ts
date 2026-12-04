import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { cache } from "react";
import { db, organisations, projectMembers, projects, users } from "@/server/db";
import { env, sessionSecret } from "@/server/env";
import { AppError } from "@/server/errors";
import type { ProjectSettings, Role, UserPrefs } from "@/lib/domain";

export type Actor = {
  userId: string;
  name: string;
  email: string;
  prefs: UserPrefs;
  role: Role;
  orgId: string;
  orgName: string;
  orgLogo: string | null;
  projectId: string;
  projectName: string;
  projectCode: string;
  tz: string;
  settings: ProjectSettings;
};
type Session = { o: string; u: string; p: string; e: number };

export const SESSION_COOKIE = "sf_session";
const WEEK = 7 * 24 * 3600;

const mac = (data: string) => createHmac("sha256", sessionSecret()).update(data).digest("base64url");
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function signSession(s: Omit<Session, "e">): string {
  const body = Buffer.from(JSON.stringify({ ...s, e: Math.floor(Date.now() / 1000) + WEEK })).toString("base64url");
  return `${body}.${mac("session:" + body)}`;
}
export function readSession(token: string | undefined): Session | null {
  const [body, sig] = (token ?? "").split(".");
  if (!body || !sig || !safeEqual(sig, mac("session:" + body))) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString()) as Session;
    return s.e > Date.now() / 1000 ? s : null;
  } catch {
    return null;
  }
}
export async function setSessionCookie(s: Omit<Session, "e">) {
  (await cookies()).set(SESSION_COOKIE, signSession(s), {
    httpOnly: true,
    sameSite: "lax",
    secure: env.APP_URL.startsWith("https://"),
    path: "/",
    maxAge: WEEK,
  });
}

/** Re-reads membership on every request, so a role or access change applies immediately. */
export async function loadActor(s: Pick<Session, "o" | "u" | "p">): Promise<Actor | null> {
  const [row] = await db
    .select({ user: users, project: projects, org: organisations, role: projectMembers.role })
    .from(projectMembers)
    .innerJoin(users, and(eq(users.id, projectMembers.userId), eq(users.active, true)))
    .innerJoin(projects, eq(projects.id, projectMembers.projectId))
    .innerJoin(organisations, eq(organisations.id, projectMembers.orgId))
    .where(and(eq(projectMembers.userId, s.u), eq(projectMembers.projectId, s.p), eq(projectMembers.orgId, s.o)));
  if (!row) return null;
  return {
    userId: row.user.id,
    name: row.user.name,
    email: row.user.email,
    prefs: row.user.prefs,
    role: row.role,
    orgId: row.org.id,
    orgName: row.org.name,
    orgLogo: row.org.logo,
    projectId: row.project.id,
    projectName: row.project.name,
    projectCode: row.project.code,
    tz: row.project.timezone,
    settings: row.project.settings,
  };
}

/**
 * The signed-in person, or null when there is no valid session.
 * Demo sessions are the only kind that exist today. With DEMO_MODE off this always returns null, so every page and
 * API stays closed. Connect real authentication (Better Auth is the planned provider) here: resolve its session to
 * { o, u, p } and pass it to loadActor. Nothing else in the app needs to change.
 */
export const currentActor = cache(async (): Promise<Actor | null> => {
  if (!env.DEMO_MODE) return null;
  const s = readSession((await cookies()).get(SESSION_COOKIE)?.value);
  return s ? loadActor(s) : null;
});
export async function requireActor(): Promise<Actor> {
  const a = await currentActor();
  if (a) return a;
  throw new AppError(
    env.DEMO_MODE ? "Your session has ended. Reload the page to continue." : "Sign-in is not configured.",
    401,
    "unauthenticated",
  );
}
