import { z } from "zod";
import { route } from "@/server/api";
import { download } from "@/server/download";
import { addEntries, entryInput, meetingPatch, updateMeeting } from "@/server/meetings";
import { minutesPdf } from "@/server/reports";

export const GET = route({ limit: ["report", 30, 60] }, async ({ actor, params }) =>
  download({ ...(await minutesPdf(actor, params.id!)), mime: "application/pdf" }),
);
export const PATCH = route({ body: meetingPatch, roles: ["pm"] }, ({ actor, body, params }) =>
  updateMeeting(actor, params.id!, body),
);
const entries = z.object({ entries: z.array(entryInput).min(1).max(30) });
export const POST = route({ body: entries, roles: ["pm"] }, ({ actor, body, params }) =>
  addEntries(actor, params.id!, body.entries),
);
