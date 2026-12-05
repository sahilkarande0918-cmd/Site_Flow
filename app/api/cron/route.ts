import { errorResponse } from "@/server/api";
import { safeEqual } from "@/server/auth/session";
import { runAutomation } from "@/server/automation/run";
import { env } from "@/server/env";
import { AppError } from "@/server/errors";
import { clientIp, rateLimit } from "@/server/rate-limit";

export const maxDuration = 60;
/** Called by an external scheduler (every 30 minutes on Neon's free plan) with "Authorization: Bearer <CRON_SECRET>". */
async function run(req: Request) {
  try {
    await rateLimit("cron", clientIp(req.headers), 12, 60);
    if (!env.CRON_SECRET) throw new AppError("CRON_SECRET is not set.", 503, "not_configured");
    if (!safeEqual(req.headers.get("authorization") ?? "", `Bearer ${env.CRON_SECRET}`))
      throw new AppError("Not authorised.", 401, "unauthenticated");
    return Response.json(await runAutomation({ trigger: "scheduler" }));
  } catch (e) {
    return errorResponse(e);
  }
}
export { run as GET, run as POST };
