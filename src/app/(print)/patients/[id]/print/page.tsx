import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { actorFor, can, forPatient, getSettings, requireUser } from "@/server/auth";
import { getPatient, getPatientStats } from "@/server/services/patients";
import { listPatientVisits } from "@/server/services/clinical";
import { getChart } from "@/server/services/dental-chart";
import { listPatientPlans } from "@/server/services/treatment-plans";
import { listPatientPrescriptions } from "@/server/services/prescriptions";
import { listPatientLabOrders, type PatientLabOrder } from "@/server/services/lab";
import { listPatientInvoices, listPatientPayments } from "@/server/services/billing-reads";
import { listPatientAppointments, listUpcomingPatientAppointments } from "@/server/services/appointments";
import { audit } from "@/server/services/audit";
import { db } from "@/lib/db";
import { NoAccess } from "@/components/no-access";
import { LogoMark } from "@/components/brand";
import { ageOn, formatDate, formatDateTime, today, toZoned } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import {
  appointmentStatusMeta,
  genderLabels,
  invoiceStatusMeta,
  patientCategoryLabels,
  paymentMethodLabels,
  planItemStatusMeta,
  planStatusMeta,
  registrationSourceLabels,
  toothConditionMeta,
  treatmentRecordStatusMeta,
  visitStatusMeta,
} from "@/lib/labels";
import { labStage, labWorkName } from "@/lib/lab";
import { fullAddress, logoUrl } from "@/lib/settings";
import { formatSurfaces, formatTeeth, toothLabel, toothOrder, type ToothNotation } from "@/lib/teeth";
import { cn } from "@/lib/utils";
import { PrintToolbar } from "../../../print-toolbar";

export async function generateMetadata({ params }: PageProps<"/patients/[id]/print">): Promise<Metadata> {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return { title: "Patient file" };
  const user = await requireUser();
  if (!can(user, "patients.view")) return { title: "Patient file" };
  const patient = await getPatient(id);
  return { title: patient ? `Patient file · ${patient.patientCode}` : "Patient file" };
}

/** The whole patient file on paper: details, medical history, chart, treatments and money, as the reader's role allows. */
export default async function PrintPatientPage({ params }: PageProps<"/patients/[id]/print">) {
  const reader = await requireUser();
  if (!can(reader, "patients.view")) return <NoAccess what="patient records" />;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [patient, settings, user] = await Promise.all([getPatient(id), getSettings(), forPatient(reader, id)]);
  if (!patient) notFound();

  const clinical = can(user, "medical.view");
  const billing = can(user, "billing.view");
  const scheduling = can(user, "appointments.view");
  const [stats, visits, chart, plans, prescriptions, labOrders, invoices, payments, upcoming, appointments] = await Promise.all([
    getPatientStats(id),
    clinical ? listPatientVisits(id) : null,
    clinical ? getChart(id) : null,
    clinical ? listPatientPlans(id) : null,
    clinical ? listPatientPrescriptions(id) : null,
    can(user, "lab.manage") ? listPatientLabOrders(id) : [],
    billing ? listPatientInvoices(id) : null,
    billing ? listPatientPayments(id) : null,
    scheduling ? listUpcomingPatientAppointments(id) : null,
    scheduling ? listPatientAppointments(id) : null,
  ]);
  const label = `${patient.fullName} (${patient.patientCode})`;
  await audit(db, await actorFor(user), { action: "patient.print", entityType: "patient", entityId: id, patientId: id, summary: `Opened the printable file of ${label}` });

  const tz = settings.timezone;
  const currency = settings.currency;
  const notation = settings.toothNumbering as ToothNotation;
  const now = today(tz);
  const printedAt = formatDateTime(new Date(), tz);
  const age = patient.dateOfBirth ? ageOn(patient.dateOfBirth, now) : null;
  const medical = patient.medical;
  const findings = (chart ?? []).filter((c) => c.condition !== "healthy").sort((a, b) => toothOrder(a.tooth) - toothOrder(b.tooth));
  const openPlans = plans?.filter((p) => p.status !== "cancelled") ?? [];
  const history = appointments ? countBy(appointments.map((a) => a.status)) : null;

  return (
    <>
      <PrintToolbar backHref={`/patients/${id}`} backLabel="Back to the patient file" />
      {/* The preview keeps the width of an A4 sheet, so a phone pans across it rather than squashing the tables. */}
      <div className="overflow-x-auto pb-8 print:overflow-visible print:p-0">
        <article className="mx-auto w-[210mm] bg-white px-[12mm] py-[12mm] text-[12px] leading-relaxed shadow-lg print:w-auto print:p-0 print:shadow-none">
          <header className="flex items-start justify-between gap-6 border-b-2 border-[#14283F] pb-4">
            <div className="flex items-center gap-3">
              <LogoMark src={logoUrl(settings)} className="h-11" />
              <div>
                <p className="text-[17px] font-bold tracking-[0.04em] text-[#14283F]">{settings.name}</p>
                <p className="text-[11px] text-slate-600">{fullAddress(settings)}</p>
                <p className="text-[11px] text-slate-600">{[settings.phone, settings.email, settings.website].filter(Boolean).join(" · ")}</p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-[15px] font-semibold uppercase tracking-wide text-[#14283F]">Patient file</p>
              <p className="text-[11px] text-slate-600">Printed {printedAt}</p>
              <p className="text-[11px] text-slate-600">by {user.fullName}</p>
            </div>
          </header>

          <section className="mt-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-[20px] font-semibold leading-tight">{patient.fullName}</h1>
              <p className="font-mono text-[12px] text-slate-600">{patient.patientCode}</p>
            </div>
            <p className="text-right text-[11px] text-slate-600">
              {patient.mergedInto
                ? `Merged into ${patient.mergedInto.patientCode}`
                : patient.deletedAt
                  ? `Archived ${formatDateTime(patient.deletedAt, tz)}`
                  : patient.status === "inactive"
                    ? ["Inactive patient", patient.inactiveReason].filter(Boolean).join(": ")
                    : "Active patient"}
            </p>
          </section>

          {clinical && (medical?.medicalAlerts || medical?.allergies) && (
            <div className="mt-4 break-inside-avoid rounded-md border border-red-300 bg-red-50 px-3 py-2 text-red-900 [print-color-adjust:exact]">
              <p className="text-[11px] font-semibold uppercase tracking-wide">Medical alert</p>
              {medical.medicalAlerts && <p className="whitespace-pre-line">{medical.medicalAlerts}</p>}
              {medical.allergies && <p>Allergies: {medical.allergies}</p>}
            </div>
          )}

          <Section title="Personal details">
            <Fields
              rows={[
                ["Gender", patient.gender ? genderLabels[patient.gender] : null],
                ["Date of birth", patient.dateOfBirth ? `${patient.dobEstimated ? "About " : ""}${formatDate(patient.dateOfBirth)}${age !== null ? ` (${age} yrs)` : ""}` : null],
                ["Phone", patient.phone],
                ["WhatsApp", patient.whatsapp],
                ["Email", patient.email],
                ["CNIC", patient.cnic],
                ["Address", [patient.address, patient.city].filter(Boolean).join(", ") || null],
                ["Guardian", patient.guardianName],
                [
                  "Emergency contact",
                  patient.emergencyContactName
                    ? [patient.emergencyContactName, patient.emergencyContactRelation && `(${patient.emergencyContactRelation})`, patient.emergencyContactPhone].filter(Boolean).join(" ")
                    : null,
                ],
                ["Registered", formatDate(patient.registrationDate)],
                ["Category", patientCategoryLabels[patient.category] ?? patient.category],
                ["How they found us", registrationSourceLabels[patient.registrationSource] ?? patient.registrationSource],
                ["Referred by", patient.referrer ? `${patient.referrer.fullName} (${patient.referrer.patientCode})` : patient.referredByName],
                ["Dentist", patient.dentistName],
                ["Visits", `${stats.totalVisits}${stats.lastVisit ? `, last on ${formatDate(stats.lastVisit)}` : ""}`],
              ]}
            />
          </Section>

          {clinical && (
            <Section title="Medical history">
              {medical ? (
                <Fields
                  rows={[
                    ["Conditions", medical.conditions.length ? medical.conditions.join(", ") : "None recorded"],
                    ["Allergies", medical.allergies],
                    ["Current medications", medical.currentMedications],
                    ["Previous dental work", medical.previousDentalProcedures],
                    ["Blood group", medical.bloodGroup],
                    ["Special precautions", medical.specialPrecautions],
                    ["Notes", medical.notes],
                  ]}
                />
              ) : (
                <Empty>No medical history recorded.</Empty>
              )}
            </Section>
          )}

          {clinical && (
            <Section title="Dental chart" note={`Findings other than healthy, ${notation === "FDI" ? "FDI" : "Universal"} numbering`}>
              {findings.length === 0 ? (
                <Empty>No findings recorded on the chart.</Empty>
              ) : (
                <Table head={["Tooth", "Condition", "Surfaces", "Notes"]}>
                  {findings.map((f) => (
                    <tr key={f.tooth}>
                      <td className="font-medium">{toothLabel(f.tooth, notation)}</td>
                      <td>{toothConditionMeta[f.condition]?.label ?? f.condition}</td>
                      <td>{f.surfaces.length ? formatSurfaces(f.surfaces) : "—"}</td>
                      <td className="whitespace-pre-line">{f.notes ?? "—"}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </Section>
          )}

          {clinical && openPlans.length > 0 && (
            <Section title="Treatment plans">
              <div className="space-y-4">
                {openPlans.map((plan) => (
                  <div key={plan.id} className="break-inside-avoid">
                    <p className="font-semibold">
                      {plan.title}
                      <span className="font-normal text-slate-600">
                        {" · "}
                        {planStatusMeta[plan.status]?.label ?? plan.status}
                        {plan.dentistName && ` · ${plan.dentistName}`}
                        {` · ${plan.progress.done} of ${plan.progress.total} done`}
                        {billing && ` · estimate ${formatMoney(plan.estimate, currency)}`}
                      </span>
                    </p>
                    <Table head={["Procedure", "Teeth", "Status", ...(billing ? ["Estimate"] : [])]} numeric={[3]} className="mt-1.5">
                      {plan.items.map((item) => (
                        <tr key={item.id}>
                          <td>{item.description}</td>
                          <td>{item.toothNumbers.length ? formatTeeth(item.toothNumbers, notation) : "—"}</td>
                          <td>
                            {planItemStatusMeta[item.status]?.label ?? item.status}
                            {item.performedOn && ` (${formatDate(item.performedOn)})`}
                          </td>
                          {billing && <td className="whitespace-nowrap text-right tabular-nums">{item.estimatedCost ? formatMoney(item.estimatedCost, currency) : "—"}</td>}
                        </tr>
                      ))}
                    </Table>
                  </div>
                ))}
              </div>
            </Section>
          )}

          {clinical && visits && (
            <Section title="Visits and treatments" note={visits.length ? `${visits.length} visit${visits.length === 1 ? "" : "s"}, newest first` : undefined}>
              {visits.length === 0 ? (
                <Empty>No visits recorded.</Empty>
              ) : (
                <div className="divide-y divide-slate-200">
                  {visits.map((v) => (
                    <div key={v.id} className="break-inside-avoid py-3 first:pt-0">
                      <p className="font-semibold">
                        {formatDate(v.visitDate)}
                        <span className="font-normal text-slate-600">
                          {v.dentistName && ` · ${v.dentistName}`}
                          {` · ${visitStatusMeta[v.status]?.label ?? v.status}`}
                        </span>
                      </p>
                      <Fields
                        compact
                        hideEmpty
                        rows={[
                          ["Reason", v.reason],
                          ["Findings", v.clinicalFindings],
                          ["Diagnosis", v.diagnosis],
                          ["Notes", v.notes],
                          ["Next visit", v.nextVisitDate ? [formatDate(v.nextVisitDate), v.nextVisitNotes].filter(Boolean).join(": ") : null],
                        ]}
                      />
                      {v.records.length > 0 && (
                        <Table head={["Procedure", "Teeth", "Status", "Notes", ...(billing ? ["Charge"] : [])]} numeric={[4]} className="mt-2">
                          {v.records.map((r) => (
                            <tr key={r.id}>
                              <td className="font-medium">{r.treatmentName}</td>
                              <td>{r.toothNumbers.length ? formatTeeth(r.toothNumbers, notation) : "—"}</td>
                              <td>{treatmentRecordStatusMeta[r.status]?.label ?? r.status}</td>
                              <td className="whitespace-pre-line">{[r.clinicalObservations, r.procedureNotes, r.materialsUsed && `Materials: ${r.materialsUsed}`].filter(Boolean).join("\n") || "—"}</td>
                              {billing && <td className="whitespace-nowrap text-right tabular-nums">{formatMoney(r.cost, currency)}</td>}
                            </tr>
                          ))}
                        </Table>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Section>
          )}

          {clinical && prescriptions && (
            <Section title="Prescriptions" note={prescriptions.some((rx) => rx.cancelled) ? "Cancelled prescriptions are struck through" : undefined}>
              {prescriptions.length === 0 ? (
                <Empty>No prescriptions issued.</Empty>
              ) : (
                <Table head={["Date", "Number", "Dentist", "Diagnosis", "Medicines"]}>
                  {prescriptions.map((rx) => (
                    <tr key={rx.id} className={rx.cancelled ? "text-slate-400 line-through" : undefined}>
                      <td className="whitespace-nowrap">{formatDate(rx.issuedOn)}</td>
                      <td className="whitespace-nowrap font-mono">{rx.rxNumber}</td>
                      <td>{rx.dentistName}</td>
                      <td>{rx.diagnosis ?? "—"}</td>
                      <td>{rx.medicines ?? "—"}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </Section>
          )}

          {labOrders.length > 0 && (
            <Section title="Lab work">
              <Table head={["Sent", "Work", "Shade", "Laboratory", "Progress"]}>
                {labOrders.map((order) => (
                  <tr key={order.id}>
                    <td className="whitespace-nowrap">{formatDate(order.sentOn)}</td>
                    <td className="font-medium">{labWorkName(order, notation)}</td>
                    <td>{order.shade ?? "—"}</td>
                    <td>{order.laboratory}</td>
                    <td>{labProgress(order)}</td>
                  </tr>
                ))}
              </Table>
            </Section>
          )}

          {scheduling && upcoming && history && (
            <Section
              title="Appointments"
              note={[history.completed && `${history.completed} completed`, history.cancelled && `${history.cancelled} cancelled`, history.no_show && `${history.no_show} missed`].filter(Boolean).join(" · ") || undefined}
            >
              {upcoming.length === 0 ? (
                <Empty>No upcoming appointments.</Empty>
              ) : (
                <Table head={["Upcoming", "Dentist", "Treatment", "Status"]}>
                  {upcoming.map((a) => (
                    <tr key={a.id}>
                      <td className="whitespace-nowrap">{formatDateTime(a.startsAt, tz)}</td>
                      <td>{a.dentistName}</td>
                      <td>{a.treatmentName ?? "—"}</td>
                      <td>{appointmentStatusMeta[a.status]?.label ?? a.status}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </Section>
          )}

          {billing && invoices && payments && (
            <Section title="Account" note="Void invoices are listed but not counted">
              <dl className="mb-3 grid grid-cols-4 overflow-hidden rounded-md border border-slate-300 [&>div]:border-slate-300 [&>div]:px-3 [&>div]:py-2 [&>div+div]:border-l">
                <Amount label="Billed" value={formatMoney(stats.billed, currency)} />
                <Amount label="Discounts given" value={formatMoney(stats.discounts, currency)} />
                <Amount label="Paid" value={formatMoney(stats.paid, currency)} />
                <Amount label="Outstanding" value={formatMoney(stats.outstanding, currency)} strong={money(stats.outstanding).gt(0)} />
              </dl>
              {invoices.length === 0 ? (
                <Empty>No invoices.</Empty>
              ) : (
                <Table head={["Invoice", "Date", "For", "Total", "Paid", "Balance", "Status"]} numeric={[3, 4, 5]}>
                  {invoices.map((inv) => (
                    <tr key={inv.id} className={inv.status === "void" ? "text-slate-400" : undefined}>
                      <td className="whitespace-nowrap font-mono">{inv.invoiceNumber}</td>
                      <td className="whitespace-nowrap">{formatDate(inv.issueDate)}</td>
                      <td>{inv.items ?? "—"}</td>
                      <td className="whitespace-nowrap text-right tabular-nums">{formatMoney(inv.total, currency)}</td>
                      <td className="whitespace-nowrap text-right tabular-nums">{formatMoney(inv.amountPaid, currency)}</td>
                      <td className="whitespace-nowrap text-right tabular-nums">{formatMoney(inv.balance, currency)}</td>
                      <td>{invoiceStatusMeta[inv.status]?.label ?? inv.status}</td>
                    </tr>
                  ))}
                </Table>
              )}
              {payments.length > 0 && (
                <Table head={["Payment", "Date", "Method", "Invoice", "Amount"]} numeric={[4]} className="mt-3">
                  {payments.map((pay) => (
                    <tr key={pay.id} className={pay.status === "void" ? "text-slate-400" : undefined}>
                      <td className="whitespace-nowrap font-mono">{pay.receiptNumber}</td>
                      <td className="whitespace-nowrap">{formatDate(toZoned(pay.paidAt, tz).date)}</td>
                      <td>
                        {paymentMethodLabels[pay.method] ?? pay.method}
                        {pay.reference && ` · ${pay.reference}`}
                      </td>
                      <td className="whitespace-nowrap font-mono">{pay.invoiceNumber}</td>
                      <td className="whitespace-nowrap text-right tabular-nums">
                        {formatMoney(pay.amount, currency)}
                        {pay.status === "void" && <span className="block text-[10px]">Voided{pay.voidReason ? `: ${pay.voidReason}` : ""}</span>}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </Section>
          )}

          <footer className="mt-8 border-t border-slate-300 pt-3 text-[10px] text-slate-500">
            Confidential patient record of {settings.name}. It holds personal and health information: keep it secure and share it only with the patient or
            people involved in their care. Printed {printedAt} by {user.fullName}.
          </footer>
        </article>
      </div>
    </>
  );
}

/** What a piece of lab work has come to, in words. */
function labProgress(order: PatientLabOrder): string {
  switch (labStage(order)) {
    case "at_lab":
      return `At the laboratory, due ${formatDate(order.dueOn)}`;
    case "back":
      return `Ready to fit since ${formatDate(order.receivedOn)}`;
    case "fitted":
      return `Fitted ${formatDate(order.fittedOn)}`;
    case "cancelled":
      return `Cancelled: ${order.cancelReason}`;
  }
}

function countBy(values: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const v of values) counts[v] = (counts[v] ?? 0) + 1;
  return counts;
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      <div className="mb-2 flex items-baseline justify-between gap-3 border-b border-slate-300 pb-1 break-after-avoid">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-[#14283F]">{title}</h2>
        {note && <p className="text-[10.5px] text-slate-500">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Fields({ rows, compact = false, hideEmpty = false }: { rows: [string, string | null | undefined][]; compact?: boolean; hideEmpty?: boolean }) {
  const shown = hideEmpty ? rows.filter(([, value]) => value) : rows;
  if (shown.length === 0) return null;
  return (
    <dl className={cn("grid grid-cols-[130px_1fr] gap-x-3", compact ? "mt-1 gap-y-0.5" : "gap-y-1 sm:grid-cols-[130px_1fr_130px_1fr] print:grid-cols-[120px_1fr_120px_1fr]")}>
      {shown.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-slate-500">{label}</dt>
          <dd className="min-w-0 whitespace-pre-line break-words text-left">{value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function Table({ head, numeric = [], className, children }: { head: string[]; numeric?: number[]; className?: string; children: React.ReactNode }) {
  return (
    <table className={cn("w-full border-collapse text-left [&_td]:border-b [&_td]:border-slate-200 [&_td]:px-1.5 [&_td]:py-1 [&_td]:align-top [&_tr]:break-inside-avoid", className)}>
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={h} className={cn("border-b border-slate-400 px-1.5 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-slate-500", numeric.includes(i) && "text-right")}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function Amount({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-[10.5px] text-slate-500">{label}</dt>
      <dd className={cn("font-semibold tabular-nums", strong && "text-red-700")}>{value}</dd>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-slate-500">{children}</p>;
}
