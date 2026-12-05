import { route } from "@/server/api";
import { addComment, commentInput } from "@/server/items";

export const POST = route({ body: commentInput }, ({ actor, body, params }) => addComment(actor, params.id!, body));
