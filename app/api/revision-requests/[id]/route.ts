import { route } from "@/server/api";
import { decideRevision, decisionInput } from "@/server/transmittals";

export const POST = route({ body: decisionInput, roles: ["pm", "architect"] }, ({ actor, body, params }) =>
  decideRevision(actor, params.id!, body),
);
