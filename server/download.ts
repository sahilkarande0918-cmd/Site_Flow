export function download(f: { body: Uint8Array; name: string; mime: string }): Response {
  return new Response(f.body as BodyInit, {
    headers: {
      "content-type": f.mime,
      "content-disposition": `attachment; filename="${f.name.replace(/[^\w.\-]/g, "_")}"`,
      "cache-control": "private, no-store",
    },
  });
}
