import type { MetadataRoute } from "next";

/** Lets site staff add SiteFlow to their home screen. There is no service worker, so nothing confidential is cached. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SiteFlow",
    short_name: "SiteFlow",
    description: "From drawing to execution, without the delays.",
    start_url: "/overview",
    display: "standalone",
    background_color: "#E9E8E5",
    theme_color: "#E9E8E5",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
