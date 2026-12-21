import "server-only";
import { can, type CurrentUser } from "@/server/auth";
import { listDiscountAuthorizers } from "@/server/services/billing";
import type { BillableRecord } from "@/server/services/billing-reads";
import { listDentists } from "@/server/services/patients";
import type { ClinicSettings } from "@/server/services/settings";
import { listActiveTreatments } from "@/server/services/treatments";
import type { PaymentMethod } from "@/lib/billing";
import { ageOn, today } from "@/lib/dates";
import type { ToothNotation } from "@/lib/teeth";
import type { RecordOption } from "./lines";

/** Catalogue, staff and billing settings the invoice form needs, for a new invoice or a correction. */
export async function invoiceFormContext(user: CurrentUser, settings: ClinicSettings, dateOfBirth: string | null) {
  const [treatments, dentists, authorizers] = await Promise.all([listActiveTreatments(), listDentists(), listDiscountAuthorizers(settings)]);
  const clinicToday = today(settings.timezone);
  const age = dateOfBirth ? ageOn(dateOfBirth, clinicToday) : null;
  return {
    treatments,
    dentists,
    today: clinicToday,
    notation: settings.toothNumbering as ToothNotation,
    defaultDentition: age !== null && age < 6 ? ("primary" as const) : ("permanent" as const),
    billing: {
      canReceive: can(user, "payments.record"),
      methods: settings.enabledPaymentMethods as PaymentMethod[],
      authorizers,
      currency: settings.currency,
    },
  };
}

export function recordOption(r: BillableRecord): RecordOption {
  return { id: r.id, treatmentId: r.treatmentId, treatmentName: r.treatmentName, toothNumbers: r.toothNumbers, performedOn: r.performedOn, cost: r.cost, dentistName: r.dentistName };
}
