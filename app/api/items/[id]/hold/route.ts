import { route } from "@/server/api";
import { holdInput, setExecutionHold } from "@/server/transmittals";

export const POST = route({ body: holdInput }, ({ actor, body, params }) =>
  setExecutionHold(actor, params.id!, body),
);
