import { z } from "zod";
import { suggestActions } from "@/server/ai/assistant";
import { route } from "@/server/api";

const body = z.object({ notes: z.string().trim().min(10, "Write some notes first").max(20000) });
export const POST = route({ body, roles: ["pm"], limit: ["ai", 30, 300] }, ({ actor, body: b }) =>
  suggestActions(actor, b.notes),
);
