/**
 * Outbound patient messaging. Two providers are supported, each enabled by its environment variables:
 *
 * - WhatsApp Cloud API (Meta): business-initiated messages must use a template approved in WhatsApp
 *   Manager. The reminder template takes six body parameters, in this order:
 *   {{1}} patient name, {{2}} clinic name, {{3}} date, {{4}} time, {{5}} dentist, {{6}} clinic phone.
 *   POST https://graph.facebook.com/{version}/{phone-number-id}/messages (Bearer token, JSON body).
 * - Twilio SMS: POST https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json
 *   (HTTP Basic auth with the account SID and auth token, form-encoded To/From/Body).
 *
 * A provider with none of its variables set is "not configured" and nothing is sent; a provider with
 * only some of them set is a configuration error and fails loudly.
 */

import { internationalNumber } from "@/lib/utils";

export class MessagingError extends Error {}

type WhatsAppConfig = { token: string; phoneNumberId: string; templateName: string; templateLanguage: string; apiVersion: string };
type SmsConfig = { accountSid: string; authToken: string; from: string };

function readGroup<K extends string>(vars: Record<K, string>): Record<K, string> | null {
  const values = Object.fromEntries(Object.entries(vars).map(([key, name]) => [key, process.env[name as string]?.trim() ?? ""])) as Record<K, string>;
  const missing = Object.entries(vars).filter(([key]) => !values[key as K]).map(([, name]) => name);
  if (missing.length === Object.keys(vars).length) return null;
  if (missing.length) throw new MessagingError(`Messaging is partly configured: set ${missing.join(", ")} or remove the related variables.`);
  return values;
}

export function whatsappConfig(): WhatsAppConfig | null {
  return readGroup({
    token: "WHATSAPP_ACCESS_TOKEN",
    phoneNumberId: "WHATSAPP_PHONE_NUMBER_ID",
    templateName: "WHATSAPP_TEMPLATE_NAME",
    templateLanguage: "WHATSAPP_TEMPLATE_LANGUAGE",
    apiVersion: "WHATSAPP_API_VERSION",
  });
}

export function smsConfig(): SmsConfig | null {
  return readGroup({ accountSid: "TWILIO_ACCOUNT_SID", authToken: "TWILIO_AUTH_TOKEN", from: "TWILIO_FROM_NUMBER" });
}

export type MessagingStatus = { whatsapp: boolean; sms: boolean; error: string | null };

/** For the settings screen: which providers are ready, without exposing any secret. */
export function messagingStatus(): MessagingStatus {
  try {
    return { whatsapp: whatsappConfig() !== null, sms: smsConfig() !== null, error: null };
  } catch (error) {
    return { whatsapp: false, sms: false, error: (error as Error).message };
  }
}

export async function sendWhatsAppTemplate(config: WhatsAppConfig, phone: string, parameters: string[]): Promise<{ messageId: string }> {
  const response = await fetch(`https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: internationalNumber(phone),
      type: "template",
      template: {
        name: config.templateName,
        language: { policy: "deterministic", code: config.templateLanguage },
        components: [{ type: "body", parameters: parameters.map((text) => ({ type: "text", text })) }],
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await response.json().catch(() => null)) as { messages?: { id: string }[]; error?: { message?: string } } | null;
  if (!response.ok || !body?.messages?.[0]?.id) {
    throw new MessagingError(`WhatsApp rejected the message: ${body?.error?.message ?? `HTTP ${response.status}`}`);
  }
  return { messageId: body.messages[0].id };
}

export async function sendSms(config: SmsConfig, phone: string, text: string): Promise<{ messageId: string }> {
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.accountSid}:${config.authToken}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: `+${internationalNumber(phone)}`, From: config.from, Body: text }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await response.json().catch(() => null)) as { sid?: string; message?: string } | null;
  if (!response.ok || !body?.sid) throw new MessagingError(`SMS was not accepted: ${body?.message ?? `HTTP ${response.status}`}`);
  return { messageId: body.sid };
}
