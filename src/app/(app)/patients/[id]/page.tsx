import Link from "@/components/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { CalendarPlus, CreditCard, FilePlus2, Pencil, Stethoscope, TriangleAlert } from "lucide-react";
import { actorFor, can, forPatient, getSettings, requireUser, type CurrentUser } from "@/server/auth";
import { getPatient, getPatientStats, type PatientRecord, type PatientStats } from "@/server/services/patients";
import { auditPatientView } from "@/server/services/audit";
import { NoAccess } from "@/components/no-access";
import { RecordClosed } from "@/components/record-closed";
import { Avatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/alert";
import { LinkTabs, type LinkTab } from "@/components/link-tabs";
import { ageOn, formatDate, formatDateTime, formatTime, today, toZoned } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { genderLabels, patientCategoryLabels } from "@/lib/labels";
import { readParam, readUuid } from "@/lib/search-params";
import type { ClinicSettings } from "@/server/services/settings";
import { storageStatus } from "@/server/storage";
import { PatientMenu } from "./patient-menu";
import { OverviewTab } from "./overview-tab";
import { NotesTab } from "./notes-tab";
import { VisitsTab } from "./visits-tab";
import { ChartTab } from "./chart-tab";
import { PlansTab } from "./plans-tab";
import { BillingTab } from "./billing-tab";
import { AppointmentsTab } from "./appointments-tab";
import { MessagesTab } from "./messages-tab";
import { TimelineTab } from "./timeline-tab";
import { PrescriptionsTab } from "./prescriptions-tab";
import { DocumentsTab } from "./documents-tab";
import { PatientPhotoButton } from "./photo-button";

export async function generateMetadata({ params }: PageProps<"/patients/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return { title: "Patient" };
  const user = await requireUser();
  if (!can(user, "patients.view")) return { title: "Patient" };
  const patient = await getPatient(id);
  return { title: patient ? `${patient.fullName} · ${patient.patientCode}` : "Patient" };
}

type TabKey = "overview" | "visits" | "chart" | "plans" | "prescriptions" | "billing" | "documents" | "appointments" | "messages" | "notes" | "timeline";

export default async function PatientPage({ params, searchParams }: PageProps<"/patients/[id]">) {
  const reader = await requireUser();
  if (!can(reader, "patients.view")) return <NoAccess what="patient records" />;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [patient, settings, sp, user] = await Promise.all([getPatient(id), getSettings(), searchParams, forPatient(reader, id)]);
  if (!patient) notFound();
  const stats = await getPatientStats(id);
  await auditPatientView(await actorFor(user), id, `${patient.fullName} (${patient.patientCode})`);

  const tabs: (LinkTab & { key: TabKey })[] = [
    { key: "overview", label: "Overview", href: `/patients/${id}` },
    { key: "visits", label: "Visits", href: `/patients/${id}?tab=visits` },
    ...(can(user, "medical.view")
      ? [
          { key: "chart" as const, label: "Chart", href: `/patients/${id}?tab=chart` },
          { key: "plans" as const, label: "Treatment plans", href: `/patients/${id}?tab=plans` },
          { key: "prescriptions" as const, label: "Prescriptions", href: `/patients/${id}?tab=prescriptions` },
        ]
      : []),
    ...(can(user, "billing.view") ? [{ key: "billing" as const, label: "Billing", href: `/patients/${id}?tab=billing` }] : []),
    ...(can(user, "documents.view") ? [{ key: "documents" as const, label: "Documents & X-rays", href: `/patients/${id}?tab=documents` }] : []),
    ...(can(user, "appointments.view") || can(user, "followups.manage")
      ? [{ key: "appointments" as const, label: "Appointments", href: `/patients/${id}?tab=appointments` }]
      : []),
    { key: "messages", label: "Messages", href: `/patients/${id}?tab=messages` },
    { key: "notes", label: "Notes", href: `/patients/${id}?tab=notes` },
    { key: "timeline", label: "Timeline", href: `/patients/${id}?tab=timeline` },
  ];
  const requested = readParam(sp, "tab");
  const active = tabs.find((t) => t.key === requested)?.key ?? "overview";

  return (
    <div className="space-y-6">
      {readParam(sp, "registered") && (
        <Alert variant="success" title={`${patient.fullName} is registered as ${patient.patientCode}`}>
          The patient file is ready. Book an appointment or record a treatment from the buttons below.
        </Alert>
      )}
      {readParam(sp, "merged") && <Alert variant="success" title="Records merged">All visits, treatments, invoices, payments and documents of the duplicate now belong to this patient.</Alert>}
      {patient.mergedInto ? (
        <Alert variant="warning" title="This record was merged into another patient">
          Its history now lives on{" "}
          <Link className="font-medium underline" href={`/patients/${patient.mergedInto.id}`}>
            {patient.mergedInto.patientCode}
          </Link>
          .
        </Alert>
      ) : patient.deletedAt ? (
        <Alert variant="warning" title="Archived record">
          Archived on {formatDateTime(patient.deletedAt, settings.timezone)}
          {patient.deleteReason ? ` — ${patient.deleteReason}` : ""}. Restore it to book appointments or bill again.
        </Alert>
      ) : null}

      <PatientHeader patient={patient} stats={stats} user={user} settings={settings} />
      {can(reader, "medical.view") && !can(user, "medical.view") && <RecordClosed user={user} patient={patient} archived={!!patient.deletedAt} />}

      <div>
        <LinkTabs tabs={tabs} active={active} />
        <div className="pt-6">
          {active === "overview" && <OverviewTab patient={patient} user={user} settings={settings} />}
          {active === "visits" && <VisitsTab patientId={id} user={user} settings={settings} recordedVisitId={readUuid(sp, "recorded") ?? null} active={!patient.deletedAt} />}
          {active === "chart" && <ChartTab patientId={id} dateOfBirth={patient.dateOfBirth} user={user} settings={settings} active={!patient.deletedAt} />}
          {active === "plans" && <PlansTab patientId={id} dateOfBirth={patient.dateOfBirth} user={user} settings={settings} active={!patient.deletedAt} />}
          {active === "prescriptions" && <PrescriptionsTab patientId={id} user={user} active={!patient.deletedAt} />}
          {active === "billing" && (
            <BillingTab patientId={id} user={user} settings={settings} active={!patient.deletedAt} paidCount={readParam(sp, "paid") ? Number(readParam(sp, "paid")) || null : null} />
          )}
          {active === "documents" && <DocumentsTab patientId={id} user={user} settings={settings} active={!patient.deletedAt} view={readParam(sp, "docs") ?? null} />}
          {active === "appointments" && <AppointmentsTab patient={patient} user={user} settings={settings} active={!patient.deletedAt} />}
          {active === "messages" && <MessagesTab patientId={id} phone={patient.whatsapp ?? patient.phone} timeZone={settings.timezone} />}
          {active === "notes" && <NotesTab patientId={id} user={user} timeZone={settings.timezone} />}
          {active === "timeline" && <TimelineTab patientId={id} user={user} timeZone={settings.timezone} />}
        </div>
      </div>
    </div>
  );
}

function PatientHeader({ patient, stats, user, settings }: { patient: PatientRecord; stats: PatientStats; user: CurrentUser; settings: ClinicSettings }) {
  const now = today(settings.timezone);
  const age = patient.dateOfBirth ? ageOn(patient.dateOfBirth, now) : null;
  const active = !patient.deletedAt;
  const outstanding = money(stats.outstanding);
  const medical = patient.medical;
  const hasAlert = !!(medical?.medicalAlerts || medical?.allergies);
  const q = `patient=${patient.id}`;
  // The version makes the browser fetch the new photo after a change (photos are never cached).
  const photo = patient.photoKey ? `/patients/${patient.id}/photo?v=${patient.updatedAt.getTime()}` : null;

  return (
    <section className="rounded-2xl border border-border bg-card shadow-card">
      <div className="flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          {active && can(user, "patients.edit") ? (
            <PatientPhotoButton patientId={patient.id} name={patient.fullName} photo={photo} storage={storageStatus()} />
          ) : (
            <Avatar name={patient.fullName} size="xl" photo={photo} />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[22px] font-semibold tracking-tight">{patient.fullName}</h1>
              {patient.category !== "regular" && <Badge tone={patient.category === "vip" ? "amber" : "violet"}>{patientCategoryLabels[patient.category]}</Badge>}
              {patient.status === "inactive" && <Badge className="h-auto min-h-[22px] whitespace-normal py-0.5">{["Inactive", patient.inactiveReason].filter(Boolean).join(": ")}</Badge>}
              {patient.deletedAt && <Badge tone="red">Archived</Badge>}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
              <span className="font-mono font-medium text-foreground">{patient.patientCode}</span>
              <span>{patient.phone}</span>
              {(age !== null || patient.gender) && (
                <span>
                  {[age !== null ? `${patient.dobEstimated ? "~" : ""}${age} yrs` : null, patient.gender ? genderLabels[patient.gender] : null].filter(Boolean).join(" · ")}
                </span>
              )}
              <span>Registered {formatDate(patient.registrationDate)}</span>
              {patient.dentistName && <span>Dentist: {patient.dentistName}</span>}
            </p>
            {hasAlert && can(user, "medical.view") && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <div className="space-y-0.5">
                  {medical?.medicalAlerts && (
                    <p>
                      <span className="font-semibold">Medical alert:</span> {medical.medicalAlerts}
                    </p>
                  )}
                  {medical?.allergies && (
                    <p>
                      <span className="font-semibold">Allergies:</span> {medical.allergies}
                    </p>
                  )}
                </div>
              </div>
            )}
            {hasAlert && !can(user, "medical.view") && (
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-red-50 px-2 py-1 text-xs font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">
                <TriangleAlert className="size-3.5" /> Medical alert on file — the dentist will review it
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          {active && can(user, "appointments.manage") && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/appointments/new?${q}`}>
                <CalendarPlus /> Book appointment
              </Link>
            </Button>
          )}
          {active && can(user, "clinical.write") && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/treatments/record?${q}`}>
                <Stethoscope /> Record treatment
              </Link>
            </Button>
          )}
          {active && can(user, "billing.create") && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/billing/invoices/new?${q}`}>
                <FilePlus2 /> Create invoice
              </Link>
            </Button>
          )}
          {active && can(user, "payments.record") && outstanding.gt(0) && (
            <Button variant="brand" size="sm" asChild>
              <Link href={`/billing/payments/new?${q}`}>
                <CreditCard /> Collect payment
              </Link>
            </Button>
          )}
          {active && can(user, "patients.edit") && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/patients/${patient.id}/edit`}>
                <Pencil /> Edit
              </Link>
            </Button>
          )}
          <PatientMenu
            patientId={patient.id}
            patientName={patient.fullName}
            archived={!!patient.deletedAt}
            merged={!!patient.mergedInto}
            canOrderLabWork={can(user, "lab.manage")}
            canDelete={can(user, "patients.delete")}
            canMerge={can(user, "patients.merge")}
          />
        </div>
      </div>

      <dl
        className={`grid grid-cols-2 gap-px overflow-hidden rounded-b-2xl border-t border-border bg-border ${can(user, "billing.view") ? "sm:grid-cols-3 xl:grid-cols-6" : "sm:grid-cols-4"}`}
      >
        <Stat label="Total visits" value={String(stats.totalVisits)} />
        <Stat label="Last visit" value={stats.lastVisit ? formatDate(stats.lastVisit) : "Never"} />
        <Stat
          label="Next appointment"
          value={stats.nextAppointment ? formatDate(toZoned(stats.nextAppointment.startsAt, settings.timezone).date) : "None booked"}
          hint={stats.nextAppointment && `${formatTime(stats.nextAppointment.startsAt, settings.timezone)} · ${stats.nextAppointment.dentistName}`}
        />
        {can(user, "billing.view") ? (
          <>
            <Stat label="Total billed" value={formatMoney(stats.billed, settings.currency)} hint={money(stats.discounts).gt(0) ? `${formatMoney(stats.discounts, settings.currency)} discounts` : undefined} />
            <Stat label="Paid" value={formatMoney(stats.paid, settings.currency)} tone={money(stats.paid).gt(0) ? "green" : undefined} />
            <Stat label="Outstanding" value={formatMoney(outstanding, settings.currency)} tone={outstanding.gt(0) ? "red" : undefined} />
          </>
        ) : (
          <Stat label="Treatments" value={String(stats.treatments)} />
        )}
      </dl>
    </section>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string | null; tone?: "green" | "red" }) {
  return (
    <div className="bg-card px-5 py-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`mt-1 truncate text-[15px] font-semibold tabular-nums ${tone === "green" ? "text-success" : tone === "red" ? "text-danger" : ""}`}>{value}</dd>
      {hint && <dd className="truncate text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}
