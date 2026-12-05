import { z } from "zod";
import { draftFollowUp } from "@/server/ai/assistant";
import { route } from "@/server/api";

export const POST = route(
  { body: z.object({ itemId: z.uuid() }), roles: ["pm"], limit: ["ai", 30, 300] },
  ({ actor, body }) => draftFollowUp(actor, body.itemId),
);
