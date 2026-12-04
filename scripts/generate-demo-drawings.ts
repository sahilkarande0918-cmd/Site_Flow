// Regenerates demo-assets/: one PDF per seeded revision plus a manifest with checksums. Run after changing the plan.
import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { demoDrawing } from "../server/demo/drawing";
import { demoFile, demoItems } from "../server/demo/plan";

async function main() {
  await rm("demo-assets", { recursive: true, force: true });
  await mkdir("demo-assets", { recursive: true });
  const manifest: Record<string, { sha256: string; size: number }> = {};
  for (const i of demoItems())
    for (let revision = 0; revision <= i.files; revision++) {
      const bytes = await demoDrawing({ ...i, number: i.number!, revision });
      const name = demoFile(i.number!, revision);
      await writeFile(`demo-assets/${name}`, bytes);
      manifest[name] = { sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length };
    }
  await writeFile("demo-assets/manifest.json", JSON.stringify(manifest, null, 1) + "\n");
  console.log(`${Object.keys(manifest).length} drawings written to demo-assets/`);
}
void main();
