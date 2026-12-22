import { readSmsReport, smsConfig, smsSignature } from "@/server/messaging";
import { isSecret } from "@/server/secrets";
import { recordDeliveries } from "@/server/services/communications";

/** Twilio reports here what became of each SMS it took. */
export async function POST(request: Request): Promise<Response> {
  const config = smsConfig();
  if (!config) return new Response("Forbidden", { status: 403 });
  const values = new URLSearchParams(await request.text());
  if (!isSecret(request.headers.get("x-twilio-signature"), smsSignature(config, values))) return new Response("Forbidden", { status: 403 });
  await recordDeliveries(readSmsReport(values));
  return new Response(null, { status: 204 });
}
