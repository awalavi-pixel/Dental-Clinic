import { can, type CurrentUser } from "@/server/auth";
import { getChart } from "@/server/services/dental-chart";
import { listSupplierOptions } from "@/server/services/inventory";
import { listDentists } from "@/server/services/patients";
import type { ClinicSettings } from "@/server/services/settings";
import { ageOn, today as todayIn } from "@/lib/dates";
import { genderLabels } from "@/lib/labels";
import type { ToothNotation } from "@/lib/teeth";

type Patient = { id: string; fullName: string; patientCode: string; dateOfBirth: string | null; gender: string | null };

/** "34 yrs · Female", without the patient's name. */
export function ageAndGender(patient: Pick<Patient, "dateOfBirth" | "gender">, on: string, separator = " · "): string {
  return [patient.dateOfBirth ? `${ageOn(patient.dateOfBirth, on)} yrs` : null, patient.gender ? genderLabels[patient.gender] : null].filter(Boolean).join(separator);
}

/** What the form for a lab order offers. The teeth show the dental chart only to those who may see it (`viewer`, for this patient). */
export async function labFormData(viewer: CurrentUser, patient: Patient, settings: ClinicSettings) {
  const today = todayIn(settings.timezone);
  const [dentists, laboratories, chart] = await Promise.all([listDentists(), listSupplierOptions(), can(viewer, "medical.view") ? getChart(patient.id) : undefined]);
  return {
    patient: { id: patient.id, fullName: patient.fullName, patientCode: patient.patientCode, summary: ageAndGender(patient, today) },
    dentists: dentists.map((d) => ({ id: d.id, name: d.fullName })),
    laboratories,
    chart: chart && Object.fromEntries(chart.map((c) => [c.tooth, c])),
    notation: settings.toothNumbering as ToothNotation,
    defaultDentition: patient.dateOfBirth && ageOn(patient.dateOfBirth, today) < 6 ? ("primary" as const) : ("permanent" as const),
    today,
  };
}
