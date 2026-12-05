import { route } from "@/server/api";
import { db } from "@/server/db";
import { requestRevision, revisionRequestInput } from "@/server/transmittals";

export const POST = route({ body: revisionRequestInput }, async ({ actor, body, params }) => {
  const r = await db.transaction((tx) => requestRevision(tx, actor, params.id!, body.reason));
  return { id: r.id };
});
