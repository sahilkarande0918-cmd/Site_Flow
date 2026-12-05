import { askCopilot, copilotInput } from "@/server/ai/assistant";
import { route } from "@/server/api";

export const maxDuration = 60;
export const POST = route({ body: copilotInput, limit: ["copilot", 20, 300] }, ({ actor, body }) =>
  askCopilot(actor, body),
);
