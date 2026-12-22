import type { NextRequest } from "next/server";
import { readWhatsAppReports, whatsappConfig, whatsappSignature } from "@/server/messaging";
import { isSecret } from "@/server/secrets";
import { recordDeliveries } from "@/server/services/communications";

const forbidden = () => new Response("Forbidden", { status: 403 });

/** Meta's handshake when the webhook is set up: it sends the agreed token and expects its challenge back. */
export function GET(request: NextRequest): Response {
  const config = whatsappConfig();
  const query = request.nextUrl.searchParams;
  if (!config || query.get("hub.mode") !== "subscribe" || !isSecret(query.get("hub.verify_token"), config.verifyToken)) return forbidden();
  return new Response(query.get("hub.challenge"));
}

/** Meta reports here what became of the messages it took. */
export async function POST(request: NextRequest): Promise<Response> {
  const config = whatsappConfig();
  if (!config) return forbidden();
  const body = await request.text();
  if (!isSecret(request.headers.get("x-hub-signature-256"), whatsappSignature(config, body))) return forbidden();
  await recordDeliveries(readWhatsAppReports(body));
  return new Response(null, { status: 204 });
}
