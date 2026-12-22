import { z } from "zod";
import { db } from "@/lib/db";
import { today } from "@/lib/dates";
import { labWorkName } from "@/lib/lab";
import { actorFor, can, forPatient, requirePermission } from "@/server/auth";
import { audit } from "@/server/services/audit";
import { getLabOrder } from "@/server/services/lab";
import { RECORD_CLOSED } from "@/server/services/record-access";
import { loadDocumentSettings } from "@/server/services/settings";
import { LabSlipDocument } from "@/server/pdf/lab-slip-document";
import { pdfResponse } from "@/server/pdf/respond";

export async function GET(_request: Request, { params }: RouteContext<"/lab/[id]/pdf">) {
  let user;
  try {
    user = await requirePermission("lab.manage");
  } catch (error) {
    return new Response((error as Error).message, { status: 403 });
  }
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Lab order not found", { status: 404 });
  const settings = await loadDocumentSettings();
  const order = await getLabOrder(id, { today: today(settings.timezone), timeZone: settings.timezone });
  if (!order) return new Response("Lab order not found", { status: 404 });
  if (!can(await forPatient(user, order.patientId), "lab.manage")) return new Response(RECORD_CLOSED, { status: 403 });
  const response = await pdfResponse(<LabSlipDocument order={order} settings={settings} />, `Lab-${order.patient.patientCode}-${order.sentOn}.pdf`);
  await audit(db, await actorFor(user), {
    action: "lab.print",
    entityType: "lab_order",
    entityId: id,
    patientId: order.patientId,
    summary: `Downloaded the slip for ${labWorkName(order, "FDI")} at ${order.laboratory}`,
  });
  return response;
}
