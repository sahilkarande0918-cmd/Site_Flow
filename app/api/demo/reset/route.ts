import { route } from "@/server/api";
import { resetDemo } from "@/server/auth/demo";

export const POST = route({ limit: ["reset", 6, 3600] }, ({ actor }) => resetDemo(actor));
