import { z } from "zod";
import { route } from "@/server/api";
import { resolveComment } from "@/server/items";

export const PATCH = route({ body: z.object({ resolved: z.boolean() }) }, ({ actor, body, params }) =>
  resolveComment(actor, params.id!, body.resolved),
);
