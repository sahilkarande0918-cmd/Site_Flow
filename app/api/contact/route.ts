import { assertSameOrigin, errorResponse } from "@/server/api";
import { contactInput, saveEnquiry } from "@/server/contact";
import { AppError } from "@/server/errors";
import { clientIp, rateLimit } from "@/server/rate-limit";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    await rateLimit("contact", clientIp(req.headers), 5, 3600);
    const b = contactInput.safeParse(await req.json().catch(() => null));
    if (!b.success) throw new AppError(b.error.issues[0]!.message, 422, "validation");
    await saveEnquiry(b.data);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
