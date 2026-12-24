import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { can, forPatient, getSettings, requireUser } from "@/server/auth";
import { getLabOrder } from "@/server/services/lab";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { today as todayIn } from "@/lib/dates";
import { labFormData } from "../../form-data";
import { LabOrderForm } from "../../lab-order-form";

export const metadata: Metadata = { title: "Change lab order" };

export default async function EditLabOrderPage({ params }: PageProps<"/lab/[id]/edit">) {
  const user = await requireUser();
  if (!can(user, "lab.manage")) return <NoAccess what="lab work" />;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const settings = await getSettings();
  const order = await getLabOrder(id, { today: todayIn(settings.timezone), timeZone: settings.timezone });
  if (!order) notFound();
  const viewer = await forPatient(user, order.patientId);
  // Its page says why a cancelled order, or one of another dentist's patient, cannot be changed.
  if (order.cancelledAt || !can(viewer, "lab.manage")) redirect(`/lab/${id}`);

  const data = await labFormData(viewer, { id: order.patientId, ...order.patient }, settings);
  // Someone who has left, or a laboratory the clinic no longer works with, stays selectable on the order that names them.
  const withCurrent = (options: { id: string; name: string }[], current: { id: string; name: string }) => (options.some((o) => o.id === current.id) ? options : [...options, current]);
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow={
          <Link href={`/lab/${id}`} className="hover:text-foreground">
            Lab order
          </Link>
        }
        title="Change lab order"
        description={`For ${order.patient.fullName} (${order.patient.patientCode}).`}
      />
      <LabOrderForm
        {...data}
        orderId={id}
        dentists={withCurrent(data.dentists, { id: order.dentistId, name: order.dentistName })}
        laboratories={withCurrent(data.laboratories, { id: order.supplierId, name: order.laboratory })}
        defaults={{
          dentistId: order.dentistId,
          supplierId: order.supplierId,
          work: order.work,
          teeth: order.toothNumbers,
          shade: order.shade,
          instructions: order.instructions,
          sentOn: order.sentOn,
          dueOn: order.dueOn,
          receivedOn: order.receivedOn,
          fittedOn: order.fittedOn,
        }}
      />
    </div>
  );
}
