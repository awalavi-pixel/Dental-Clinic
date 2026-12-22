"use client";
import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Field, Form, SubmitButton, useSubmit } from "@/components/form";
import { Alert } from "@/components/alert";
import { createPrescriptionAction } from "@/server/actions/prescriptions";
import type { PrescriptionTemplate } from "@/server/services/prescriptions";
import { formatDate } from "@/lib/dates";
import { filledMedicines, isBlank, medicineRow, MedicinesEditor, type MedicineRow } from "./medicines-editor";

type Props = {
  patient: { id: string; fullName: string; patientCode: string; summary: string; allergies: string | null; medicalAlerts: string | null; currentMedications: string | null };
  dentists: { id: string; fullName: string }[];
  defaultDentistId: string;
  visits: { id: string; visitDate: string }[];
  defaultVisitId: string;
  templates: PrescriptionTemplate[];
  suggestions: string[];
  today: string;
};

export function PrescriptionForm(props: Props) {
  const { patient, templates } = props;
  const [dentistId, setDentistId] = useState(props.defaultDentistId);
  const [issuedOn, setIssuedOn] = useState(props.today);
  const [visitId, setVisitId] = useState(props.defaultVisitId);
  const [diagnosis, setDiagnosis] = useState("");
  const [advice, setAdvice] = useState("");
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<MedicineRow[]>(() => [medicineRow()]);
  const [templateId, setTemplateId] = useState("");
  const form = useSubmit(createPrescriptionAction);

  // A template adds its medicines and fills diagnosis and advice only where nothing is written yet.
  const applyTemplate = (id: string) => {
    setTemplateId(id);
    const template = templates.find((t) => t.id === id);
    if (!template) return;
    setRows((current) => [...current.filter((r) => !isBlank(r)), ...template.items.map((item) => medicineRow(item))]);
    if (!diagnosis.trim() && template.diagnosis) setDiagnosis(template.diagnosis);
    if (!advice.trim() && template.advice) setAdvice(template.advice);
  };

  return (
    <Form
      className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]"
      onSubmit={(e) => {
        e.preventDefault();
        form.submit({ patientId: patient.id, visitId, dentistId, issuedOn, diagnosis, advice, notes, items: filledMedicines(rows) });
      }}
    >
      <div className="min-w-0 space-y-6">
        {(patient.allergies || patient.medicalAlerts) && (
          <Alert variant="danger" title="Check before prescribing">
            {patient.allergies && (
              <span className="block">
                <strong>Allergies:</strong> {patient.allergies}
              </span>
            )}
            {patient.medicalAlerts && (
              <span className="block">
                <strong>Medical alert:</strong> {patient.medicalAlerts}
              </span>
            )}
          </Alert>
        )}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Medicines</CardTitle>
              <CardDescription>Written by the prescribing dentist. Suggestions come from medicines this clinic has prescribed before.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <MedicinesEditor rows={rows} onChange={setRows} suggestions={props.suggestions} error={form.error} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Diagnosis and advice</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field label="Diagnosis or complaint" htmlFor="rx-diagnosis" hint="Printed on the prescription" error={form.error("diagnosis")}>
              <Textarea id="rx-diagnosis" rows={2} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
            </Field>
            <Field label="Advice for the patient" htmlFor="rx-advice" hint="Printed on the prescription" error={form.error("advice")}>
              <Textarea id="rx-advice" rows={3} value={advice} onChange={(e) => setAdvice(e.target.value)} />
            </Field>
            <Field label="Internal notes" htmlFor="rx-notes" hint="Kept on file, not printed" error={form.error("notes")}>
              <Textarea id="rx-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6 xl:sticky xl:top-20">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{patient.fullName}</CardTitle>
              <CardDescription>
                {patient.patientCode}
                {patient.summary && ` · ${patient.summary}`}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {patient.currentMedications && (
              <p className="rounded-lg bg-muted px-3 py-2 text-[13px]">
                <span className="font-medium">Current medicines:</span> {patient.currentMedications}
              </p>
            )}
            <Field label="Prescribing dentist" htmlFor="rx-dentist" required error={form.error("dentistId")}>
              <Select id="rx-dentist" value={dentistId} onChange={(e) => setDentistId(e.target.value)}>
                <option value="">Select dentist…</option>
                {props.dentists.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Date" htmlFor="rx-date" required error={form.error("issuedOn")}>
              <Input id="rx-date" type="date" max={props.today} value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} />
            </Field>
            <Field label="Visit" htmlFor="rx-visit" error={form.error("visitId")}>
              <Select id="rx-visit" value={visitId} onChange={(e) => setVisitId(e.target.value)}>
                <option value="">Not linked to a visit</option>
                {props.visits.map((v) => (
                  <option key={v.id} value={v.id}>
                    Visit of {formatDate(v.visitDate)}
                  </option>
                ))}
              </Select>
            </Field>
            {templates.length > 0 && (
              <Field label="Start from a template" htmlFor="rx-template" hint="Adds the template's medicines to the list">
                <Select id="rx-template" value={templateId} onChange={(e) => applyTemplate(e.target.value)}>
                  <option value="">Choose a template…</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <SubmitButton variant="brand" className="w-full" pending={form.pending}>
              Issue prescription
            </SubmitButton>
          </CardContent>
        </Card>
      </div>
    </Form>
  );
}
