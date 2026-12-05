import { route } from "@/server/api";
import { download } from "@/server/download";
import { AppError } from "@/server/errors";
import { checkImport, commitImport, importInput, importTemplate, readRegister } from "@/server/importer";
import { FORMATS } from "@/server/reports";

export const maxDuration = 60;
/** The empty template. */
export const GET = route({ roles: ["pm"], limit: ["report", 30, 60] }, async ({ actor }) =>
  download({ body: await importTemplate(actor), name: "siteflow-register-template.xlsx", mime: FORMATS.xlsx }),
);
/** Step 1: read the file and propose a mapping. Nothing is stored. */
export const PUT = route({ roles: ["pm"], limit: ["import", 30, 600] }, async ({ req }) => {
  const f = (await req.formData()).get("file");
  if (!(f instanceof File)) throw new AppError("Choose a file.");
  if (f.size > 4 * 1024 * 1024)
    throw new AppError("Registers can be up to 4 MB. Remove images from the sheet or split it.");
  return readRegister(f.name, Buffer.from(await f.arrayBuffer()));
});
/** Step 2: check every row. */
export const POST = route({ body: importInput, roles: ["pm"] }, ({ actor, body }) => checkImport(actor, body));
/** Step 3: create the valid rows. */
export const PATCH = route({ body: importInput, roles: ["pm"], limit: ["import", 30, 600] }, ({ actor, body }) =>
  commitImport(actor, body),
);
