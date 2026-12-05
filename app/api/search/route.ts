import { route } from "@/server/api";
import { globalSearch } from "@/server/search";

export const GET = route({ limit: ["search", 120, 60] }, ({ actor, req }) =>
  globalSearch(actor, new URL(req.url).searchParams.get("q") ?? ""),
);
