import type { ClinicSettings } from "@/server/services/settings";
import { labWorkInText } from "@/lib/lab";
import { fillTemplate, internationalNumber } from "@/lib/utils";

/** The clinic's text telling a patient that their work is back, and the WhatsApp chat it opens in. */
export function labMessage(settings: ClinicSettings, patient: { fullName: string; phone: string; whatsapp: string | null }, work: string) {
  const message = fillTemplate(settings.whatsappLabTemplate, { patient: patient.fullName, clinic: settings.name, work: labWorkInText(work), phone: settings.phone });
  return { message, chatUrl: `https://wa.me/${internationalNumber(patient.whatsapp ?? patient.phone)}?text=${encodeURIComponent(message)}` };
}
