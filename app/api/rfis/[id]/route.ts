import { z } from "zod";
import { route } from "@/server/api";
import { actOnRfi, addRfiComment, rfiActionInput } from "@/server/rfis";

export const POST = route({ body: rfiActionInput }, ({ actor, body, params }) => actOnRfi(actor, params.id!, body));
const message = z.object({ body: z.string().trim().min(1, "Write a message").max(4000) });
export const PUT = route({ body: message }, ({ actor, body, params }) => addRfiComment(actor, params.id!, body.body));
