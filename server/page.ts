import { notFound, redirect } from "next/navigation";
import { type Actor, currentActor } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import type { Role } from "@/lib/domain";

/** The signed-in person for a page. Pages for certain roles only look like they do not exist to everyone else. */
export async function pageActor(...roles: Role[]): Promise<Actor> {
  const a = await currentActor();
  if (!a) redirect("/login");
  if (roles.length && !roles.includes(a.role)) notFound();
  return a;
}
/** Shows the "not found" screen when a service says so, and passes every other error on. */
export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof AppError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  }
}
export type Search = Promise<Record<string, string | string[] | undefined>>;
export const flat = async (s: Search): Promise<Record<string, string>> =>
  Object.fromEntries(Object.entries(await s).flatMap(([k, v]) => (v === undefined ? [] : [[k, Array.isArray(v) ? (v[0] ?? "") : v]])));
export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
