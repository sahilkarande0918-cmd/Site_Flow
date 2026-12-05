import { z } from "zod";
import { route } from "@/server/api";
import { setEntryDone } from "@/server/meetings";

export const PATCH = route({ body: z.object({ done: z.boolean() }) }, ({ actor, body, params }) =>
  setEntryDone(actor, params.id!, body.done),
);
