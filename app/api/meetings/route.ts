import { route } from "@/server/api";
import { createMeeting, meetingInput } from "@/server/meetings";

export const POST = route({ body: meetingInput, roles: ["pm"] }, ({ actor, body }) => createMeeting(actor, body));
