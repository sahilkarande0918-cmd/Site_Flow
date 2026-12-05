import { route } from "@/server/api";
import { download } from "@/server/download";
import { transmittalPdf } from "@/server/reports";
import { acknowledgeTransmittal } from "@/server/transmittals";

export const GET = route({ limit: ["report", 30, 60] }, async ({ actor, params }) =>
  download({ ...(await transmittalPdf(actor, params.id!)), mime: "application/pdf" }),
);
export const POST = route({}, ({ actor, params }) => acknowledgeTransmittal(actor, params.id!));
