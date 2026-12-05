import { route } from "@/server/api";
import { createRfi, rfiInput } from "@/server/rfis";

export const POST = route({ body: rfiInput }, ({ actor, body }) => createRfi(actor, body));
