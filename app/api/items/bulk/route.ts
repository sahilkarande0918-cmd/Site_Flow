import { route } from "@/server/api";
import { bulkInput, bulkUpdate } from "@/server/workflow";

export const maxDuration = 60;
export const POST = route({ body: bulkInput, roles: ["pm"], limit: ["bulk", 40, 60] }, ({ actor, body }) =>
  bulkUpdate(actor, body),
);
