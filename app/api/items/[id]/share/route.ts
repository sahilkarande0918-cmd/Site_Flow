import { route } from "@/server/api";
import { shareInput, shareReference } from "@/server/workflow";

export const POST = route({ body: shareInput }, ({ actor, body, params }) => shareReference(actor, params.id!, body));
