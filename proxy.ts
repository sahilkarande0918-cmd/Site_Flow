import { type NextRequest, NextResponse } from "next/server";

/** Adds a strict Content-Security-Policy with a fresh nonce to every page. */
export function proxy(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV === "development";
  const bucket = process.env.STORAGE_PROVIDER === "s3" && process.env.S3_ENDPOINT ? new URL(process.env.S3_ENDPOINT).origin : "";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${bucket}`,
    "font-src 'self' data:",
    `connect-src 'self' ${bucket}${dev ? " ws:" : ""}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  headers.set("x-path", req.nextUrl.pathname); // lets the login page return people to where they were going
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", csp);
  return res;
}
export const config = {
  matcher: [{ source: "/((?!api|_next/static|_next/image|favicon.ico|icon|manifest).*)", missing: [{ type: "header", key: "next-router-prefetch" }] }],
};
