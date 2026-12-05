// Checks a private bucket before going live: upload, download, privacy, expiry and removal through signed links.
// Usage: node --env-file=.env.local --import tsx scripts/check-storage.ts
import { randomBytes, randomUUID } from "node:crypto";
import { env } from "../server/env";
import { sha256, storage } from "../server/storage";

let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok    " : "FAILED"} ${name} ${detail}`);
};
async function main() {
  if (env.STORAGE_PROVIDER !== "s3") return console.log("STORAGE_PROVIDER is local, so there is no bucket to check.");
  const key = `check/${randomUUID()}.pdf`;
  const bytes = randomBytes(200_000);
  const put = await fetch(await storage.putUrl(key, "application/pdf"), {
    method: "PUT",
    body: bytes as BodyInit,
    headers: { "content-type": "application/pdf" },
  });
  check("browser-style upload with a signed link", put.ok, put.status);
  check("content arrives unchanged", sha256(await storage.read(key)) === sha256(bytes));
  const o = { name: "Slab é (rev 1).pdf", mime: "application/pdf", inline: false };
  const url = await storage.getUrl(key, o);
  const get = await fetch(url);
  check("download with a signed link", get.ok && (await get.arrayBuffer()).byteLength === bytes.length, get.status);
  check("file name is passed on", (get.headers.get("content-disposition") ?? "").includes("Slab"), get.headers.get("content-disposition"));
  const open = await fetch(url.split("?")[0]!);
  check("the bucket is private", !open.ok, open.status);
  const altered = await fetch(url.replace(/X-Amz-Signature=.{6}/, "X-Amz-Signature=000000"));
  check("an altered link is refused", !altered.ok, altered.status);
  const brief = await storage.getUrl(key, { ...o, ttl: 1 });
  await new Promise((r) => setTimeout(r, 2500));
  const late = await fetch(brief);
  check("an expired link is refused", !late.ok, late.status);
  const cors = await fetch(url, { headers: { origin: env.APP_URL } });
  const allowed = cors.headers.get("access-control-allow-origin");
  check(`the bucket accepts requests from ${env.APP_URL} (CORS)`, allowed === "*" || allowed === env.APP_URL, allowed ?? "no header, see docs/DEPLOYMENT.md");
  await storage.remove(key);
  check("removal", !(await fetch(url)).ok);
  process.exitCode = failed ? 1 : 0;
}
void main();
