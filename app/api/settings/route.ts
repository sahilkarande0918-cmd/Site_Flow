import { route } from "@/server/api";
import { settingsInput, updateSettings } from "@/server/settings";

export const PATCH = route({ body: settingsInput, roles: ["pm"] }, ({ actor, body }) => updateSettings(actor, body));
