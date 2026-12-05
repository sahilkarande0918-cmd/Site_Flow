import { z } from "zod";
import { route } from "@/server/api";
import { addMember, memberInput, removeMember } from "@/server/settings";

export const POST = route({ body: memberInput, roles: ["pm"] }, ({ actor, body }) => addMember(actor, body));
export const DELETE = route({ body: z.object({ id: z.uuid() }), roles: ["pm"] }, ({ actor, body }) =>
  removeMember(actor, body.id),
);
