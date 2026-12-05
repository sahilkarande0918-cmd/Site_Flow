import { after, NextResponse } from "next/server";
import type { z } from "zod";
import { type Actor, requireActor } from "@/server/auth/session";
import { deliverEmails } from "@/server/automation/run";
import { env } from "@/server/env";
import { AppError, forbidden, fromDatabase } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import type { Role } from "@/lib/domain";

export function errorResponse(e: unknown): NextResponse {
  const known = e instanceof AppError ? e : fromDatabase(e);
  if (known) return NextResponse.json({ error: known.message, code: known.code }, { status: known.status });
  console.error(e);
  return NextResponse.json({ error: "Something went wrong on our side. Please try again.", code: "server" }, { status: 500 });
}

/** State-changing requests must come from our own pages. Together with SameSite=Lax cookies this blocks CSRF. */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) throw forbidden("This request did not come from SiteFlow.");
  const host = new URL(origin).host;
  if (host !== req.headers.get("host") && host !== new URL(env.APP_URL).host)
    throw forbidden("This request did not come from SiteFlow.");
}

type Ctx<B, P> = { actor: Actor; body: B; params: P; req: Request };
type Options<S extends z.ZodType> = { body?: S; roles?: Role[]; limit?: [bucket: string, max: number, windowSec: number] };

/** Wraps a route handler with session, origin, role, rate-limit and body checks, and uniform error replies. */
export function route<S extends z.ZodType = z.ZodType<undefined>, P = Record<string, string>>(
  o: Options<S>,
  fn: (ctx: Ctx<z.infer<S>, P>) => Promise<unknown>,
) {
  return async (req: Request, { params }: { params: Promise<P> }): Promise<Response> => {
    try {
      const write = req.method !== "GET";
      if (write) assertSameOrigin(req);
      const actor = await requireActor();
      if (o.roles && !o.roles.includes(actor.role)) throw forbidden();
      const [bucket, max, win] = o.limit ?? ["write", 240, 60];
      if (write || o.limit) await rateLimit(bucket, actor.userId, max, win);
      let body: unknown;
      if (o.body) {
        const r = o.body.safeParse(await req.json().catch(() => null));
        if (!r.success) {
          const i = r.error.issues[0]!;
          throw new AppError(i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message, 422, "validation");
        }
        body = r.data;
      }
      const out = await fn({ actor, body: body as z.infer<S>, params: await params, req });
      // Emails about what just happened go out right after the reply. Anything missed is sent by the scheduler.
      if (write)
        after(() => deliverEmails({ projectId: actor.projectId }).catch((e) => console.error("Email delivery", e)));
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}
