import { route } from "@/server/api";
import { revisionFileUrl } from "@/server/files";

export const maxDuration = 60;
export const GET = route({ limit: ["file", 600, 60] }, async ({ actor, params, req }) => {
  const q = new URL(req.url).searchParams;
  const location = await revisionFileUrl(actor, params.id!, {
    original: q.has("original"),
    inline: !q.has("download"),
  });
  return new Response(null, { status: 302, headers: { location, "cache-control": "private, no-store" } });
});
