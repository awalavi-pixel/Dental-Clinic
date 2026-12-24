import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { CalendarDays, FileDown } from "lucide-react";
import { can, forPatient, getSettings, requireUser } from "@/server/auth";
import { getLabOrder } from "@/server/services/lab";
import { Alert } from "@/components/alert";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { RecordClosed } from "@/components/record-closed";
import { ShareButton } from "@/components/share-button";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate, formatDateTime, today as todayIn } from "@/lib/dates";
import { isLate, labStage, labStageMeta, labWorkName } from "@/lib/lab";
import { readParam } from "@/lib/search-params";
import type { ToothNotation } from "@/lib/teeth";
import { ageAndGender } from "../form-data";
import { LabOrderActions } from "../lab-actions";
import { labMessage } from "../message";

export const metadata: Metadata = { title: "Lab order" };

export default async function LabOrderPage({ params, searchParams }: PageProps<"/lab/[id]">) {
  const user = await requireUser();
  if (!can(user, "lab.manage")) return <NoAccess what="lab work" />;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [settings, sp] = await Promise.all([getSettings(), searchParams]);
  const { timezone: timeZone } = settings;
  const today = todayIn(timeZone);
  const order = await getLabOrder(id, { today, timeZone });
  if (!order) notFound();
  const { patient } = order;
  if (!can(await forPatient(user, order.patientId), "lab.manage")) {
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader title="Lab order" />
        <RecordClosed user={user} patient={{ id: order.patientId, fullName: patient.fullName }} archived={!!patient.deletedAt} />
      </div>
    );
  }
  const stage = labStage(order);
  const name = labWorkName(order, settings.toothNumbering as ToothNotation);

  const progress: { label: string; note: string | null; done: boolean }[] = [
    { label: "Sent to the laboratory", note: formatDate(order.sentOn, "long"), done: true },
    order.receivedOn
      ? { label: "Back at the clinic", note: formatDate(order.receivedOn, "long"), done: true }
      : { label: "Expected back", note: formatDate(order.dueOn, "long"), done: false },
    ...(stage === "cancelled" ? [] : [{ label: "Fitted", note: order.fittedOn && formatDate(order.fittedOn, "long"), done: !!order.fittedOn }]),
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {readParam(sp, "created") && stage === "at_lab" && (
        <Alert variant="success" title="Lab order saved">
          Download the slip and send it with the impression. It carries the patient ID instead of the name.
        </Alert>
      )}
      {isLate(order, today) && (
        <Alert variant="warning" title="The laboratory is late">
          The work should have been back on {formatDate(order.dueOn, "long")}.{order.laboratoryPhone && ` Call ${order.laboratory}: ${order.laboratoryPhone}.`}
        </Alert>
      )}
      {stage === "cancelled" && (
        <Alert variant="warning" title="Cancelled order">
          Cancelled {formatDateTime(order.cancelledAt, timeZone)}: {order.cancelReason}
        </Alert>
      )}

      <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[22px] font-semibold tracking-tight">{name}</h1>
              <StatusBadge meta={labStageMeta} value={stage} />
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
              <Link href={`/patients/${order.patientId}`} className="font-medium text-foreground hover:text-brand">
                {patient.fullName}
              </Link>
              <span className="font-mono">{patient.patientCode}</span>
              <span>{ageAndGender(patient, today)}</span>
              <span>{patient.phone}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <a href={`/lab/${id}/pdf`} target="_blank" rel="noreferrer">
                <FileDown /> Slip
              </a>
            </Button>
            <ShareButton href={`/lab/${id}/pdf`} />
            <LabOrderActions
              order={{ id, name, stage, patientId: order.patientId, patientName: patient.fullName, dentistId: order.dentistId }}
              whatsapp={order.nextVisitAt ? null : labMessage(settings, patient, order.work)}
              offerBooking={!order.nextVisitAt && !patient.deletedAt && can(user, "appointments.manage")}
              today={today}
              size="sm"
            />
          </div>
        </div>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardHeader>
            <CardTitle>Order</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y divide-border text-[13px]">
              <Row label="Laboratory">
                {order.laboratory}
                {order.laboratoryContact && ` · ${order.laboratoryContact}`}
                {order.laboratoryPhone && (
                  <>
                    {" · "}
                    <a href={`tel:${order.laboratoryPhone}`} className="whitespace-nowrap hover:text-brand">
                      {order.laboratoryPhone}
                    </a>
                  </>
                )}
              </Row>
              <Row label="Dentist">{order.dentistName}</Row>
              <Row label="Shade">{order.shade ?? "—"}</Row>
              <Row label="Instructions">{order.instructions ?? "—"}</Row>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Progress</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="space-y-3">
              {progress.map((step) => (
                <li key={step.label} className="flex gap-3 text-[13px]">
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${step.done ? "bg-brand" : "border border-muted-foreground"}`} />
                  <div className={step.done ? undefined : "text-muted-foreground"}>
                    <p className="font-medium">{step.label}</p>
                    {step.note && <p className="text-xs text-muted-foreground">{step.note}</p>}
                  </div>
                </li>
              ))}
            </ol>
            {(stage === "at_lab" || stage === "back") && (
              <p className="mt-4 flex items-start gap-2 border-t border-border pt-4 text-[13px]">
                <CalendarDays className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                {order.nextVisitAt ? (
                  <span>
                    Next visit:{" "}
                    <Link href={`/appointments/${order.nextVisitId}`} className="text-brand hover:underline">
                      {formatDateTime(order.nextVisitAt, timeZone)}
                    </Link>
                  </span>
                ) : (
                  <span className="text-muted-foreground">The patient has no visit booked.</span>
                )}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3 py-2.5 first:pt-0 last:pb-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-line break-words text-left">{children}</dd>
    </div>
  );
}
