import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { z } from "zod";
import { assertSameOrigin, errorResponse } from "@/server/api";
import { enterDemo } from "@/server/auth/demo";
import { requireActor, SESSION_COOKIE, setSessionCookie } from "@/server/auth/session";
import { db, projectMembers } from "@/server/db";
import { env } from "@/server/env";
import { AppError, forbidden } from "@/server/errors";
import { clientIp } from "@/server/rate-limit";
import { ROLES } from "@/lib/domain";

/** Choose one of the five demo accounts. Also used to switch between them. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    if (!env.DEMO_MODE) throw forbidden("Choosing an account is available only in the demonstration.");
    const body = z.object({ role: z.enum(ROLES) }).safeParse(await req.json().catch(() => null));
    if (!body.success) throw new AppError("Choose one of the five accounts.");
    await enterDemo(body.data.role, clientIp(req.headers));
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Move to another project of the same organisation. */
export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const a = await requireActor();
    const body = z.object({ projectId: z.uuid() }).safeParse(await req.json().catch(() => null));
    if (!body.success) throw new AppError("Choose a project.");
    const p = body.data.projectId;
    const [m] = await db
      .select()
      .from(projectMembers)
      .where(
        and(eq(projectMembers.projectId, p), eq(projectMembers.userId, a.userId), eq(projectMembers.orgId, a.orgId)),
      );
    if (!m) throw forbidden("You are not a member of that project.");
    await setSessionCookie({ o: a.orgId, u: a.userId, p });
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Log out. The demo workspace itself is kept, so logging in again continues where it was left. */
export async function DELETE(req: Request) {
  try {
    assertSameOrigin(req);
    (await cookies()).delete(SESSION_COOKIE);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
