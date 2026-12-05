import { after } from "next/server";
import { route } from "@/server/api";
import { db } from "@/server/db";
import { ensureControlledCopy } from "@/server/files";
import { latestRevision, transition, transitionInput } from "@/server/workflow";

export const maxDuration = 60;
export const POST = route({ body: transitionInput }, async ({ actor, body, params }) => {
  const item = await transition(actor, params.id!, body);
  // Prepare the stamped copy right away. If this fails it is made when first opened.
  if (body.action === "approve" && item.status !== "approved")
    after(async () => {
      const rev = await latestRevision(db, item.id);
      if (rev) await ensureControlledCopy(rev.id);
    });
  return { status: item.status, version: item.version };
});
