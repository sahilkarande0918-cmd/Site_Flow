import { route } from "@/server/api";
import { cancelUpload, fileUrl, finaliseUpload } from "@/server/files";

export const maxDuration = 60;
/** Checks access on every request, then hands over to a link that works for five minutes. */
export const GET = route({ limit: ["file", 600, 60] }, async ({ actor, params, req }) => {
  const location = await fileUrl(actor, params.id!, !new URL(req.url).searchParams.has("download"));
  return new Response(null, { status: 302, headers: { location, "cache-control": "private, no-store" } });
});
export const POST = route({}, ({ actor, params }) => finaliseUpload(actor, params.id!));
export const DELETE = route({}, ({ actor, params }) => cancelUpload(actor, params.id!));
