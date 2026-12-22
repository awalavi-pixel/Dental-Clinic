import { z } from "zod";
import { db } from "@/lib/db";
import { actorFor, can, forPatient, requirePermission } from "@/server/auth";
import { audit } from "@/server/services/audit";
import { getPrescription } from "@/server/services/prescriptions";
import { RECORD_CLOSED } from "@/server/services/record-access";
import { loadDocumentSettings } from "@/server/services/settings";
import { PrescriptionDocument } from "@/server/pdf/prescription-document";
import { pdfResponse } from "@/server/pdf/respond";

export async function GET(_request: Request, { params }: RouteContext<"/prescriptions/[id]/pdf">) {
  let user;
  try {
    user = await requirePermission("medical.view");
  } catch (error) {
    return new Response((error as Error).message, { status: 403 });
  }
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Prescription not found", { status: 404 });
  const [prescription, settings] = await Promise.all([getPrescription(id), loadDocumentSettings()]);
  if (!prescription) return new Response("Prescription not found", { status: 404 });
  if (!can(await forPatient(user, prescription.patient.id), "medical.view")) return new Response(RECORD_CLOSED, { status: 403 });
  const response = await pdfResponse(<PrescriptionDocument prescription={prescription} settings={settings} />, `${prescription.rxNumber}.pdf`);
  await audit(db, await actorFor(user), {
    action: "prescription.print",
    entityType: "prescription",
    entityId: prescription.id,
    patientId: prescription.patient.id,
    summary: `Downloaded prescription ${prescription.rxNumber} as PDF`,
  });
  return response;
}
