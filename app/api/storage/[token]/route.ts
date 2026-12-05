import { errorResponse } from "@/server/api";
import { AppError } from "@/server/errors";
import { disposition, readTicket, storage } from "@/server/storage";
import { MAX_FILE_BYTES } from "@/lib/domain";

// Local storage and the bundled sample drawings. With STORAGE_PROVIDER=s3 the browser talks to the bucket directly.
type Ctx = { params: Promise<{ token: string }> };
export async function GET(_req: Request, { params }: Ctx) {
  try {
    const t = readTicket((await params).token, "get");
    const bytes = await storage.read(t.k).catch(() => {
      throw new AppError("This file is no longer in storage.", 404, "missing");
    });
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": t.m,
        "content-length": String(bytes.length),
        "content-disposition": disposition(t.n ?? "file", !!t.i),
        "cache-control": "private, no-store",
        // Uploaded documents are untrusted: nothing inside them may run in our origin.
        "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
export async function PUT(req: Request, { params }: Ctx) {
  try {
    const t = readTicket((await params).token, "put");
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = req.body?.getReader();
    for (let r = await reader?.read(); r && !r.done; r = await reader!.read()) {
      size += r.value.length;
      if (size > MAX_FILE_BYTES) throw new AppError("Files can be up to 100 MB.", 413);
      chunks.push(r.value);
    }
    await storage.write(t.k, Buffer.concat(chunks), t.m);
    return new Response(null, { status: 200 });
  } catch (e) {
    return errorResponse(e);
  }
}
