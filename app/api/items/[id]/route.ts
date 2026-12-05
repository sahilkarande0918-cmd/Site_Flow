import { route } from "@/server/api";
import { editInput, editItem } from "@/server/items";

export const PATCH = route({ body: editInput }, ({ actor, body, params }) => editItem(actor, params.id!, body));
