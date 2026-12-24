import Link from "@/components/link";
import { CalendarCheck2, FilePlus2, Pill, Stethoscope } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import { listPatientVisits, type PatientVisit } from "@/server/services/clinical";
import type { ClinicSettings } from "@/server/services/settings";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/alert";
import { EmptyState } from "@/components/empty-state";
import { formatDate, formatTime } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { invoiceStatusMeta, treatmentRecordStatusMeta, visitStatusMeta } from "@/lib/labels";
import { formatTeeth, type ToothNotation } from "@/lib/teeth";
import { CompleteRecordButton } from "./visit-actions";

export async function VisitsTab({
  patientId,
  user,
  settings,
  recordedVisitId,
  active,
}: {
  patientId: string;
  user: CurrentUser;
  settings: ClinicSettings;
  recordedVisitId: string | null;
  active: boolean;
}) {
  const visits = await listPatientVisits(patientId);
  const recorded = recordedVisitId ? visits.find((v) => v.id === recordedVisitId) : undefined;
  const record =
    active && can(user, "clinical.write") ? (
      <Button variant="brand" size="sm" asChild>
        <Link href={`/treatments/record?patient=${patientId}`}>
          <Stethoscope /> Record treatment
        </Link>
      </Button>
    ) : null;

  return (
    <div className="space-y-4">
      {recorded && (
        <Alert variant="success" title="Treatment recorded">
          {recorded.records.length} {recorded.records.length === 1 ? "procedure was" : "procedures were"} saved to the visit of {formatDate(recorded.visitDate)}.
          {can(user, "billing.view") &&
            recorded.invoices.map((inv) => (
              <span key={inv.id}>
                {" "}
                Invoice{" "}
                <Link href={`/billing/invoices/${inv.id}`} className="font-medium underline">
                  {inv.invoiceNumber}
                </Link>{" "}
                — {formatMoney(inv.total, settings.currency)}, balance {formatMoney(inv.balance, settings.currency)}.
              </span>
            ))}
        </Alert>
      )}
      {visits.length === 0 ? (
        <Card>
          <EmptyState icon={CalendarCheck2} title="No visits yet" description="A visit opens when the patient is checked in or when treatment is recorded." action={record} />
        </Card>
      ) : (
        <>
          {record && <div className="flex justify-end">{record}</div>}
          {visits.map((visit) => (
            <VisitCard key={visit.id} visit={visit} patientId={patientId} user={user} settings={settings} active={active} />
          ))}
        </>
      )}
    </div>
  );
}

function VisitCard({ visit, patientId, user, settings, active }: { visit: PatientVisit; patientId: string; user: CurrentUser; settings: ClinicSettings; active: boolean }) {
  const clinical = can(user, "medical.view");
  const billing = can(user, "billing.view");
  const notation = settings.toothNumbering as ToothNotation;
  const unbilled = visit.records.filter((r) => !r.invoice);
  const bookedFor = visit.appointmentStartsAt && `Appointment at ${formatTime(visit.appointmentStartsAt, settings.timezone)}`;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold">{formatDate(visit.visitDate, "long")}</h3>
            <StatusBadge meta={visitStatusMeta} value={visit.status} />
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {[
              visit.dentistName,
              visit.checkInAt ? `Checked in ${formatTime(visit.checkInAt, settings.timezone)}` : null,
              visit.checkOutAt ? `out ${formatTime(visit.checkOutAt, settings.timezone)}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            {bookedFor && " · "}
            {bookedFor && can(user, "appointments.view") ? (
              <Link href={`/appointments/${visit.appointmentId}`} className="text-brand hover:underline">
                {bookedFor}
              </Link>
            ) : (
              bookedFor
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {active && can(user, "clinical.write") && visit.status === "in_progress" && (
            <Button variant="brand" size="sm" asChild>
              <Link href={`/treatments/record?visit=${visit.id}`}>
                <Stethoscope /> Record treatment
              </Link>
            </Button>
          )}
          {active && can(user, "prescriptions.write") && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/prescriptions/new?patient=${patientId}&visit=${visit.id}`}>
                <Pill /> Prescription
              </Link>
            </Button>
          )}
          {active && can(user, "billing.create") && unbilled.length > 0 && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/billing/invoices/new?patient=${patientId}&visit=${visit.id}`}>
                <FilePlus2 /> Invoice {unbilled.length === 1 ? "treatment" : `${unbilled.length} treatments`}
              </Link>
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-4 px-5 py-4">
        {(visit.reason || (clinical && (visit.clinicalFindings || visit.diagnosis))) && (
          <dl className="grid gap-3 text-[13px] sm:grid-cols-3">
            {visit.reason && <Detail label="Reason for visit" value={visit.reason} />}
            {clinical && visit.clinicalFindings && <Detail label="Clinical findings" value={visit.clinicalFindings} />}
            {clinical && visit.diagnosis && <Detail label="Diagnosis (dentist)" value={visit.diagnosis} />}
          </dl>
        )}

        {visit.records.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">No treatment recorded for this visit.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {visit.records.map((r) => (
              <li key={r.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-medium">{r.treatmentName}</span>
                    {r.toothNumbers.length > 0 && <Badge tone="blue">Tooth {formatTeeth(r.toothNumbers, notation)}</Badge>}
                    <StatusBadge meta={treatmentRecordStatusMeta} value={r.status} />
                  </div>
                  <div className="flex items-center gap-3">
                    {billing && <span className="text-[13px] tabular-nums">{formatMoney(r.cost, settings.currency)}</span>}
                    {billing &&
                      (r.invoice ? (
                        <Link href={`/billing/invoices/${r.invoice.id}`} className="text-xs font-medium text-brand hover:underline">
                          {r.invoice.number}
                        </Link>
                      ) : (
                        <Badge tone="amber">Not invoiced</Badge>
                      ))}
                    {active && r.status === "in_progress" && can(user, "clinical.write") && <CompleteRecordButton recordId={r.id} name={r.treatmentName} />}
                  </div>
                </div>
                {clinical && (r.clinicalObservations || r.procedureNotes || r.materialsUsed) && (
                  <dl className="mt-2 grid gap-2 text-xs sm:grid-cols-3">
                    {r.clinicalObservations && <Detail label="Observations" value={r.clinicalObservations} />}
                    {r.procedureNotes && <Detail label="Procedure notes" value={r.procedureNotes} />}
                    {r.materialsUsed && <Detail label="Materials used" value={r.materialsUsed} />}
                  </dl>
                )}
              </li>
            ))}
          </ul>
        )}

        {billing && visit.invoices.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {visit.invoices.map((inv) => (
              <Link
                key={inv.id}
                href={`/billing/invoices/${inv.id}`}
                className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-accent"
              >
                <span className="font-medium">{inv.invoiceNumber}</span>
                <StatusBadge meta={invoiceStatusMeta} value={inv.status} />
                <span className="tabular-nums text-muted-foreground">
                  {formatMoney(inv.total, settings.currency)}
                  {inv.status !== "void" && inv.status !== "paid" ? ` · due ${formatMoney(inv.balance, settings.currency)}` : ""}
                </span>
              </Link>
            ))}
          </div>
        )}

        {visit.nextVisitDate && (
          <p className="text-[13px]">
            <span className="text-muted-foreground">Next visit:</span> {formatDate(visit.nextVisitDate)}
            {visit.nextVisitNotes ? ` — ${visit.nextVisitNotes}` : ""}
          </p>
        )}
      </div>
    </Card>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-wrap">{value}</dd>
    </div>
  );
}
