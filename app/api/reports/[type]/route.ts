import { route } from "@/server/api";
import { download } from "@/server/download";
import { AppError } from "@/server/errors";
import { registerQuery } from "@/server/register";
import { exportRegisterFile, exportReport, type Format, FORMATS, reportParams } from "@/server/reports";

export const maxDuration = 60;
export const GET = route({ limit: ["report", 30, 60] }, async ({ actor, params, req }) => {
  const q = Object.fromEntries(new URL(req.url).searchParams);
  const format = (q.format ?? "pdf") as Format;
  if (!Object.hasOwn(FORMATS, format)) throw new AppError("Choose PDF, Excel or CSV.");
  return download(
    params.type === "register"
      ? await exportRegisterFile(actor, registerQuery.parse(q), format)
      : await exportReport(actor, params.type!, format, reportParams.parse(q)),
  );
});
