import Link from "@/components/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BellRing, CalendarDays, Clock, MessageSquare, Receipt, Stethoscope, UserRound } from "lucide-react";
import { can, forPatient, getSettings, requireUser } from "@/server/auth";
import { getAppointment, listBookableDentists } from "@/server/services/appointments";
import { closedOn } from "@/server/services/days-off";
import { listPatientLabOrders } from "@/server/services/lab";
import { appointmentTemplateValues } from "@/server/services/reminders";
import { messagingStatus } from "@/server/messaging";
import { NoAccess } from "@/components/no-access";
import { Alert } from "@/components/alert";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { actionable, rescheduleContext } from "@/lib/appointments";
import { appointmentSourceLabels, appointmentStatusMeta, commStatusMeta, communicationPurposeLabels, reminderStatusMeta } from "@/lib/labels";
import { formatClock, formatDate, formatDateTime, formatDuration, today, toZoned } from "@/lib/dates";
import { formatLeadTime } from "@/lib/settings";
import { fillTemplate, formatList, internationalNumber } from "@/lib/utils";
import { readParam } from "@/lib/search-params";
import type { ToothNotation } from "@/lib/teeth";
import { LabNotices } from "../../lab/lab-notices";
import { AppointmentActionBar } from "../appointment-actions";
import { ReminderButtons } from "./reminder-panel";

export const metadata: Metadata = { title: "Appointment" };

export default async function AppointmentPage({ params, searchParams }: PageProps<"/appointments/[id]">) {
  const user = await requireUser();
  if (!can(user, "appointments.view")) return <NoAccess what="appointments" />;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [appt, settings, sp] = await Promise.all([getAppointment(id), getSettings(), searchParams]);
  if (!appt) notFound();
  const canManage = can(user, "appointments.manage");
  const dentists = canManage ? await listBookableDentists() : [];

  const tz = settings.timezone;
  const start = toZoned(appt.startsAt, tz);
  const end = toZoned(appt.endsAt, tz);
  const now = new Date();
  const duration = Math.round((appt.endsAt.getTime() - appt.startsAt.getTime()) / 60_000);
  const upcoming = (appt.status === "scheduled" || appt.status === "confirmed") && appt.startsAt > now;
  const closed = upcoming ? await closedOn(settings, start.date, appt.dentistId) : null;
  // What the laboratory is making matters until the patient has been seen.
  const unseen = upcoming || appt.status === "arrived" || appt.status === "in_treatment";
  const labOrders = unseen && can(await forPatient(user, appt.patientId), "lab.manage") ? await listPatientLabOrders(appt.patientId) : [];

  const message = fillTemplate(
    settings.whatsappReminderTemplate,
    appointmentTemplateValues(settings, { patientName: appt.patientName, dentistName: appt.dentistName, startsAt: appt.startsAt }),
  );
  const chatPhone = appt.patientWhatsapp ?? appt.patientPhone;
  const messaging = messagingStatus();
  const channel = settings.reminderChannel === "sms" ? "sms" : "whatsapp";
  const providerReady = channel === "sms" ? messaging.sms : messaging.whatsapp;

  const progress: { label: string; at: Date | null; note?: string | null }[] = [
    { label: `Booked${appt.createdByName ? ` by ${appt.createdByName}` : ""}`, at: appt.createdAt },
    { label: "Confirmed", at: appt.confirmedAt },
    { label: "Checked in", at: appt.arrivedAt },
    { label: "Treatment started", at: appt.startedAt },
    { label: "Completed", at: appt.completedAt },
    { label: "Cancelled", at: appt.cancelledAt, note: appt.cancelReason },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {readParam(sp, "booked") && (
        <Alert variant="success" title="Appointment booked">
          {appt.patientName} is booked with {appt.dentistName} on {formatDate(start.date, "long")} at {formatClock(start.time)}.
        </Alert>
      )}
      {closed && (
        <Alert variant="warning" title={closed}>
          Move this appointment to another day, or leave it if the patient will be seen all the same.
        </Alert>
      )}
      <LabNotices orders={labOrders} visitDate={start.date} today={today(tz)} notation={settings.toothNumbering as ToothNotation} />

      <section className="rounded-2xl border border-border bg-card shadow-card">
        <div className="flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <Avatar name={appt.patientName} size="lg" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/patients/${appt.patientId}`} className="text-xl font-semibold tracking-tight hover:text-brand">
                  {appt.patientName}
                </Link>
                <StatusBadge meta={appointmentStatusMeta} value={appt.status} />
              </div>
              <p className="mt-1 text-[13px] text-muted-foreground">
                <span className="font-mono">{appt.patientCode}</span> · {appt.patientPhone}
              </p>
              <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
                <div className="flex items-center gap-2">
                  <CalendarDays className="size-4 text-muted-foreground" />
                  <dd className="font-medium">{formatDate(start.date, "long")}</dd>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="size-4 text-muted-foreground" />
                  <dd className="font-medium">
                    {formatClock(start.time)} – {formatClock(end.time)} <span className="font-normal text-muted-foreground">({formatDuration(duration)})</span>
                  </dd>
                </div>
                <div className="flex items-center gap-2">
                  <UserRound className="size-4 text-muted-foreground" />
                  <dd className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ backgroundColor: appt.dentistColor ?? undefined }} />
                    {appt.dentistName}
                  </dd>
                </div>
                <div className="flex items-center gap-2">
                  <Stethoscope className="size-4 text-muted-foreground" />
                  <dd>{appt.treatmentName ?? "Consultation"}</dd>
                </div>
              </dl>
            </div>
          </div>
          <div className="flex flex-col gap-2 lg:max-w-[55%] lg:shrink-0 lg:items-end">
            {canManage && !appt.patientDeletedAt && (
              <AppointmentActionBar appointment={actionable(appt, now, tz)} reschedule={rescheduleContext(settings, dentists, now)} />
            )}
            {(appt.status === "arrived" || appt.status === "in_treatment") && can(await forPatient(user, appt.patientId), "clinical.write") && (
              <Button asChild size="sm" variant="secondary">
                <Link href={`/treatments/record?appointment=${appt.id}`}>
                  <Stethoscope /> Record treatment for this visit
                </Link>
              </Button>
            )}
            {appt.visitId && can(user, "billing.view") && (
              <Button asChild size="sm" variant="secondary">
                <Link href={`/patients/${appt.patientId}?tab=billing`}>
                  <Receipt /> Invoice &amp; payment
                </Link>
              </Button>
            )}
          </div>
        </div>
        {(appt.notes || appt.source) && (
          <div className="grid gap-4 border-t border-border px-5 py-4 text-[13px] sm:grid-cols-[160px_1fr] sm:px-6">
            <span className="text-muted-foreground">Booked via</span>
            <span>{appointmentSourceLabels[appt.source] ?? appt.source}</span>
            <span className="text-muted-foreground">Notes</span>
            <span className="whitespace-pre-wrap text-left">{appt.notes ?? "—"}</span>
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Progress</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="space-y-3">
              {progress
                .filter((p) => p.at)
                .map((p) => (
                  <li key={p.label} className="flex gap-3 text-[13px]">
                    <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand" />
                    <div>
                      <p className="font-medium">{p.label}</p>
                      <p className="text-xs text-muted-foreground">{formatDateTime(p.at, tz)}</p>
                      {p.note && <p className="mt-0.5 text-xs">Reason: {p.note}</p>}
                    </div>
                  </li>
                ))}
            </ol>
            {appt.visitId && (
              <p className="mt-4 text-[13px] text-muted-foreground">
                A visit was opened for this appointment.{" "}
                <Link className="text-brand hover:underline" href={`/patients/${appt.patientId}?tab=visits`}>
                  View visits
                </Link>
              </p>
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div>
                <CardTitle className="flex items-center gap-2">
                  <BellRing className="size-4 text-brand" /> Reminders
                </CardTitle>
                <CardDescription>
                  {settings.remindersEnabled
                    ? `Automatic ${channel === "sms" ? "SMS" : "WhatsApp"} reminders: ${formatList(settings.reminderOffsetsMinutes.map(formatLeadTime))} before.`
                    : "Automatic reminders are switched off in Settings."}
                  {settings.remindersEnabled && !providerReady && ` ${channel === "sms" ? "SMS" : "WhatsApp"} sending is not configured, so automatic reminders are skipped.`}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {appt.reminders.length > 0 && (
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {appt.reminders.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-[13px]">
                      <span>
                        {formatLeadTime(r.offsetMinutes)} before · {formatDateTime(r.scheduledFor, tz)}
                      </span>
                      <span className="flex items-center gap-2">
                        {r.lastError && <span className="max-w-64 truncate text-xs text-muted-foreground" title={r.lastError}>{r.lastError}</span>}
                        <StatusBadge meta={reminderStatusMeta} value={r.status} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {upcoming && canManage ? (
                <ReminderButtons
                  appointmentId={appt.id}
                  patientId={appt.patientId}
                  message={message}
                  chatUrl={`https://wa.me/${internationalNumber(chatPhone)}?text=${encodeURIComponent(message)}`}
                  providerReady={providerReady}
                  channelLabel={channel === "sms" ? "SMS" : "WhatsApp"}
                />
              ) : (
                <p className="text-[13px] text-muted-foreground">Reminders apply to upcoming appointments only.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MessageSquare className="size-4 text-brand" /> Messages
              </CardTitle>
            </CardHeader>
            <CardContent>
              {appt.messages.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">No messages for this appointment yet.</p>
              ) : (
                <ul className="space-y-3">
                  {appt.messages.map((m) => (
                    <li key={m.id} className="rounded-lg border border-border px-3 py-2.5 text-[13px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          {communicationPurposeLabels[m.purpose] ?? m.purpose} · {m.channel === "sms" ? "SMS" : m.channel === "whatsapp" ? "WhatsApp" : m.channel}
                        </span>
                        <StatusBadge meta={commStatusMeta} value={m.status} />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatDateTime(m.createdAt, tz)} · {m.staffName ?? "Automatic"}
                        {m.status === "logged" && " · opened in WhatsApp and sent by staff"}
                      </p>
                      {m.error && <p className="mt-1 text-xs text-danger">{m.error}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
