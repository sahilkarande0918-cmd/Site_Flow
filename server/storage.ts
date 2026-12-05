import { createHash, createHmac } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { AwsClient } from "aws4fetch";
import { safeEqual } from "@/server/auth/session";
import { env, sessionSecret } from "@/server/env";
import { AppError } from "@/server/errors";

// Private object storage. Browsers upload and download directly using short-lived signed URLs.
// "local" signs URLs to our own route; "s3" signs URLs to the bucket. Keys under demo/ are the synthetic
// sample drawings shipped with the app and are always read from disk.

const UPLOAD_TTL = 15 * 60;
const DOWNLOAD_TTL = 5 * 60;

interface StorageProvider {
  putUrl(key: string, mime: string): Promise<string>;
  getUrl(key: string, o: GetOptions): Promise<string>;
  read(key: string): Promise<Buffer>;
  write(key: string, data: Uint8Array, mime: string): Promise<void>;
  remove(key: string): Promise<void>;
}
type GetOptions = { name: string; mime: string; inline: boolean; ttl?: number };

const root = path.resolve(/* turbopackIgnore: true */ process.cwd(), env.LOCAL_STORAGE_DIR);
const demoRoot = path.resolve(process.cwd(), "demo-assets");
function diskPath(key: string): string {
  const base = key.startsWith("demo/") ? demoRoot : root;
  const full = path.resolve(base, key.replace(/^demo\//, ""));
  if (!full.startsWith(base + path.sep)) throw new AppError("Invalid file path.", 400);
  return full;
}

const disposition = (name: string, inline: boolean) =>
  `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\w.\- ]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`;

type Ticket = { k: string; op: "get" | "put"; e: number; n?: string; m: string; i?: boolean };
const mac = (b: string) => createHmac("sha256", sessionSecret()).update("storage:" + b).digest("base64url");
function ticketUrl(t: Ticket): string {
  const body = Buffer.from(JSON.stringify(t)).toString("base64url");
  return `/api/storage/${body}.${mac(body)}`;
}
export function readTicket(token: string, op: Ticket["op"]): Ticket {
  const [body = "", sig = ""] = token.split(".");
  if (!safeEqual(sig, mac(body))) throw new AppError("This link is not valid.", 403, "bad_link");
  const t = JSON.parse(Buffer.from(body, "base64url").toString()) as Ticket;
  if (t.op !== op) throw new AppError("This link is not valid.", 403, "bad_link");
  if (t.e < Date.now() / 1000) throw new AppError("This link has expired. Open the file again from SiteFlow.", 403, "expired");
  return t;
}
export { disposition };

const local: StorageProvider = {
  putUrl: async (k, m) => ticketUrl({ k, op: "put", m, e: Math.floor(Date.now() / 1000) + UPLOAD_TTL }),
  getUrl: async (k, o) =>
    ticketUrl({ k, op: "get", m: o.mime, n: o.name, i: o.inline, e: Math.floor(Date.now() / 1000) + (o.ttl ?? DOWNLOAD_TTL) }),
  read: async (k) => readFile(diskPath(k)),
  async write(k, data) {
    const p = diskPath(k);
    await mkdir(path.dirname(p), { recursive: true });
    await writeFile(p, data);
  },
  remove: async (k) => rm(diskPath(k), { force: true }),
};

const aws = () =>
  new AwsClient({
    accessKeyId: env.S3_ACCESS_KEY_ID!,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
    region: env.S3_REGION,
    service: "s3",
  });
const objectUrl = (key: string) =>
  `${env.S3_ENDPOINT!.replace(/\/$/, "")}/${env.S3_BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`;
async function presign(method: "GET" | "PUT" | "DELETE", key: string, ttl: number, query: Record<string, string> = {}) {
  const url = new URL(objectUrl(key));
  url.searchParams.set("X-Amz-Expires", String(ttl));
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return (await aws().sign(url, { method, aws: { signQuery: true } })).url;
}
/**
 * A plain fetch on a signed address. Passing a signed Request object instead would make Next.js send the body in chunks
 * without a length, which S3 refuses with 501.
 */
async function s3(method: "GET" | "PUT" | "DELETE", key: string, body?: Uint8Array, mime?: string) {
  const url = await presign(method, key, 120);
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, {
      method,
      body: body as BodyInit | undefined,
      headers: mime ? { "content-type": mime } : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    }).catch((e: Error) => e);
    const status = res instanceof Error ? 0 : res.status;
    if (!(res instanceof Error) && (res.ok || (method === "DELETE" && status === 404))) return res;
    if (attempt < 3 && [0, 429, 500, 502, 503, 504].includes(status)) {
      await new Promise((r) => setTimeout(r, attempt * 400));
      continue;
    }
    console.error(`Storage ${method} ${status}: ${(res instanceof Error ? res.message : await res.text().catch(() => "")).slice(0, 300)}`);
    throw new AppError(status === 404 ? "The uploaded file was not found in storage." : "File storage is unavailable.", 502, "storage");
  }
}
const bucket: StorageProvider = {
  putUrl: (k) => presign("PUT", k, UPLOAD_TTL),
  getUrl: (k, o) =>
    presign("GET", k, o.ttl ?? DOWNLOAD_TTL, {
      "response-content-disposition": disposition(o.name, o.inline),
      "response-content-type": o.mime,
    }),
  read: async (k) => Buffer.from(await (await s3("GET", k)).arrayBuffer()),
  write: async (k, d, m) => void (await s3("PUT", k, d, m)),
  remove: async (k) => void (await s3("DELETE", k)),
};

const forKey = (key: string) => (key.startsWith("demo/") || env.STORAGE_PROVIDER === "local" ? local : bucket);
export const storage: StorageProvider = {
  putUrl: (k, m) => forKey(k).putUrl(k, m),
  getUrl: (k, o) => forKey(k).getUrl(k, o),
  read: (k) => forKey(k).read(k),
  write: (k, d, m) => forKey(k).write(k, d, m),
  remove: (k) => (k.startsWith("demo/") ? Promise.resolve() : forKey(k).remove(k)),
};
export const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
export const localSize = async (key: string) => (await stat(diskPath(key))).size;
