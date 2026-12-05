import { route } from "@/server/api";
import { createUpload, uploadInput } from "@/server/files";

export const POST = route({ body: uploadInput, limit: ["upload", 200, 600] }, ({ actor, body }) =>
  createUpload(actor, body),
);
