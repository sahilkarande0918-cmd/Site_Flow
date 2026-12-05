import { route } from "@/server/api";
import { progressInput, updateProgress } from "@/server/workflow";

export const POST = route({ body: progressInput }, ({ actor, body, params }) =>
  updateProgress(actor, params.id!, body),
);
