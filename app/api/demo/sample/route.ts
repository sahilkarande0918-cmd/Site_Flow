import { z } from "zod";
import { route } from "@/server/api";
import { demoDrawing } from "@/server/demo/drawing";
import { demoFile } from "@/server/demo/plan";
import { env } from "@/server/env";
import { AppError, forbidden } from "@/server/errors";
import { getItemDetail } from "@/server/item-detail";

/** A synthetic drawing for the next revision of an item, so a demonstration needs no files of its own. */
export const GET = route({ limit: ["sample", 60, 300] }, async ({ actor, req }) => {
  if (!env.DEMO_MODE) throw forbidden();
  const id = z.uuid().safeParse(new URL(req.url).searchParams.get("item"));
  if (!id.success) throw new AppError("Choose a drawing.");
  const i = await getItemDetail(actor, id.data);
  const top = i.revisions[0];
  const revision = Math.min(9, top ? (top.status === "draft" ? top.number : top.number + 1) : 0);
  const pdf = await demoDrawing({ ...i, number: i.label, revision });
  return new Response(pdf as BodyInit, {
    headers: { "content-type": "application/pdf", "x-filename": demoFile(i.label.replace(/[^\w.-]/g, "-"), revision) },
  });
});
