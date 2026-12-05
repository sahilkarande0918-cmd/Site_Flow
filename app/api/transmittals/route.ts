import { route } from "@/server/api";
import { issueInput, issueTransmittal } from "@/server/transmittals";

export const POST = route({ body: issueInput, roles: ["pm", "architect"] }, async ({ actor, body }) => {
  const t = await issueTransmittal(actor, body);
  return { id: t.id, number: t.number };
});
