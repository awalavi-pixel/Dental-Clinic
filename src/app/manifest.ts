import type { MetadataRoute } from "next";
import { shortName } from "@/lib/settings";
import { getSettings } from "@/server/auth";

export const dynamic = "force-dynamic";

/** What a browser needs to install the app on a computer or phone, where it opens like any other program. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { name } = await getSettings();
  return {
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    name,
    short_name: shortName(name),
    description: `Clinic management system of ${name}`,
    background_color: "#0a1220",
    theme_color: "#0a1220",
    icons: [
      { src: "/app-icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/app-icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/app-icon-full.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
