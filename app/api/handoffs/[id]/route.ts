import { route } from "@/server/api";
import { acknowledgeReference } from "@/server/workflow";

export const POST = route({}, ({ actor, params }) => acknowledgeReference(actor, params.id!));
