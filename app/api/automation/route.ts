import { z } from "zod";
import { route } from "@/server/api";
import { retryFailed, runAutomation } from "@/server/automation/run";
import { env } from "@/server/env";
import { forbidden } from "@/server/errors";

export const maxDuration = 60;
const run = z.object({ aheadHours: z.number().int().min(0).max(72).default(48) });
/** Demo only: runs this workspace's automation now, looking ahead so reminders can be shown without waiting. */
export const POST = route({ body: run, roles: ["pm"], limit: ["automation", 10, 300] }, ({ actor, body }) => {
  if (!env.DEMO_MODE) throw forbidden("This button exists only in the demonstration. The scheduler runs automation.");
  return runAutomation({ trigger: "demo", projectId: actor.projectId, aheadHours: body.aheadHours });
});
const retry = z.object({ kind: z.enum(["job", "delivery"]), id: z.uuid() });
export const PATCH = route({ body: retry, roles: ["pm"] }, async ({ actor, body }) => ({
  retried: await retryFailed(actor, body.kind, body.id),
}));
