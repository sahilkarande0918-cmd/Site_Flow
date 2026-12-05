import { route } from "@/server/api";
import { matchFiles, matchInput } from "@/server/importer";

export const POST = route({ body: matchInput, limit: ["match", 30, 600] }, ({ actor, body }) =>
  matchFiles(actor, body),
);
