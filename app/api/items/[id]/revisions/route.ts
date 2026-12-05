import { route } from "@/server/api";
import { addRevision, revisionInput } from "@/server/files";

export const POST = route({ body: revisionInput }, async ({ actor, body, params }) => {
  const r = await addRevision(actor, params.id!, body);
  return { id: r.id, number: r.number };
});
