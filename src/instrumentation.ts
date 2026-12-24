/** Called by Next.js when the server starts. It answers nobody before this is done. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await (await import("@/server/start")).start();
}
