import { z } from "zod";
import { route } from "@/server/api";
import { addDependency, removeDependency } from "@/server/items";

const body = z.object({ dependsOnId: z.uuid() });
export const POST = route({ body }, ({ actor, body: b, params }) => addDependency(actor, params.id!, b.dependsOnId));
export const DELETE = route({ body }, ({ actor, body: b, params }) =>
  removeDependency(actor, params.id!, b.dependsOnId),
);
