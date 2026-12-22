import { loadLogo } from "@/server/services/settings";

/** The clinic's logo, for the sign-in page, the sidebar and printed files. Each logo has its own address (logoUrl), so browsers keep it for good. */
export async function GET() {
  const image = await loadLogo();
  if (!image) return new Response("The clinic has no logo of its own.", { status: 404 });
  return new Response(new Uint8Array(image), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
}
