"use client";
import { useState, useTransition } from "react";
import { ArrowRight, GitMerge } from "lucide-react";
import { PatientPicker, type PickedPatient } from "@/components/patient-picker";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/alert";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useAction } from "@/components/form";
import { serverAnswer } from "@/components/server-answer";
import { formatDate } from "@/lib/dates";
import { mergePatientsAction, mergeSummary } from "@/server/actions/patients";
import type { MergeSummary } from "@/server/services/patients";

export function MergeForm({ initialPrimary }: { initialPrimary: MergeSummary | null }) {
  const [primary, setPrimary] = useState<MergeSummary | null>(initialPrimary);
  const [duplicate, setDuplicate] = useState<MergeSummary | null>(null);
  const [, startLoad] = useTransition();
  const merge = useAction(mergePatientsAction);

  const pick = (setter: (s: MergeSummary | null) => void) => (p: PickedPatient | null) => {
    if (!p) return setter(null);
    startLoad(async () => setter(await serverAnswer(mergeSummary(p.id))));
  };
  const asPicked = (s: MergeSummary | null): PickedPatient | null => (s ? { id: s.id, fullName: s.fullName, patientCode: s.patientCode, phone: s.phone } : null);
  const same = primary && duplicate && primary.id === duplicate.id;

  return (
    <div className="space-y-6">
      <div className="grid items-start gap-4 md:grid-cols-[1fr_auto_1fr]">
        <Side title="Duplicate (will be archived)" summary={duplicate} picker={<PatientPicker value={asPicked(duplicate)} onChange={pick(setDuplicate)} placeholder="Search the duplicate record" />} />
        <div className="hidden self-center md:block">
          <ArrowRight className="size-5 text-muted-foreground" />
        </div>
        <Side title="Keep this record" summary={primary} picker={<PatientPicker value={asPicked(primary)} onChange={pick(setPrimary)} placeholder="Search the record to keep" />} />
      </div>

      {same && <Alert variant="danger">Choose two different patients.</Alert>}

      <div className="flex justify-end">
        <ConfirmDialog
          title="Merge these records?"
          description={
            primary && duplicate
              ? `All history of ${duplicate.fullName} (${duplicate.patientCode}) moves to ${primary.fullName} (${primary.patientCode}). Empty details on the kept record are filled from the duplicate. This cannot be undone automatically.`
              : ""
          }
          confirmLabel="Merge records"
          destructive
          onConfirm={() => primary && duplicate && merge.execute(primary.id, duplicate.id)}
        >
          <Button variant="brand" size="lg" disabled={!primary || !duplicate || !!same || merge.pending}>
            <GitMerge /> Merge records
          </Button>
        </ConfirmDialog>
      </div>
    </div>
  );
}

function Side({ title, summary, picker }: { title: string; summary: MergeSummary | null; picker: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {picker}
        {summary && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
            <dt className="text-muted-foreground">Registered</dt>
            <dd>{formatDate(summary.registrationDate)}</dd>
            <dt className="text-muted-foreground">Date of birth</dt>
            <dd>{summary.dateOfBirth ? formatDate(summary.dateOfBirth) : "—"}</dd>
            <dt className="text-muted-foreground">Email / CNIC</dt>
            <dd className="truncate">{[summary.email, summary.cnic].filter(Boolean).join(" · ") || "—"}</dd>
            <dt className="text-muted-foreground">History</dt>
            <dd>
              {summary.appointments} appointments, {summary.visits} visits, {summary.treatments} treatments, {summary.invoices} invoices, {summary.payments} payments,{" "}
              {summary.documents} documents
            </dd>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}
