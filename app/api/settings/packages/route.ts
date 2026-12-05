import { z } from "zod";
import { route } from "@/server/api";
import { addPackage, packageInput, removePackage } from "@/server/settings";

export const POST = route({ body: packageInput, roles: ["pm"] }, ({ actor, body }) => addPackage(actor, body));
export const DELETE = route({ body: z.object({ id: z.uuid() }), roles: ["pm"] }, ({ actor, body }) =>
  removePackage(actor, body.id),
);
