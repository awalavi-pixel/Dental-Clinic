"use client";
import Link from "@/components/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Field, Form, SubmitButton, useSubmit } from "@/components/form";
import { saveTemplateAction } from "@/server/actions/prescriptions";
import type { PrescriptionTemplate, TemplateFormInput } from "@/server/services/prescriptions";
import { filledMedicines, medicineRow, MedicinesEditor, type MedicineRow } from "../medicines-editor";

export function TemplateForm({ template, suggestions }: { template: PrescriptionTemplate | null; suggestions: string[] }) {
  const [name, setName] = useState(template?.name ?? "");
  const [diagnosis, setDiagnosis] = useState(template?.diagnosis ?? "");
  const [advice, setAdvice] = useState(template?.advice ?? "");
  const [rows, setRows] = useState<MedicineRow[]>(() => (template?.items.length ? template.items.map((item) => medicineRow(item)) : [medicineRow()]));
  const form = useSubmit((input: TemplateFormInput) => saveTemplateAction(template?.id ?? null, input));

  return (
    <Form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        form.submit({ name, diagnosis, advice, items: filledMedicines(rows) });
      }}
    >
      <Card>
        <CardContent className="pt-5">
          <Field label="Template name" htmlFor="template-name" required error={form.error("name")} className="max-w-md">
            <Input id="template-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. After extraction" />
          </Field>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Medicines</CardTitle>
            <CardDescription>Added to the prescription when the template is chosen; the dentist can still change them.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <MedicinesEditor rows={rows} onChange={setRows} suggestions={suggestions} error={form.error} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Diagnosis and advice</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Field label="Diagnosis" htmlFor="template-diagnosis" error={form.error("diagnosis")}>
            <Textarea id="template-diagnosis" rows={4} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
          </Field>
          <Field label="Advice to the patient" htmlFor="template-advice" error={form.error("advice")}>
            <Textarea id="template-advice" rows={4} value={advice} onChange={(e) => setAdvice(e.target.value)} />
          </Field>
        </CardContent>
      </Card>
      {form.formError && (
        <p className="text-[13px] text-danger" role="alert">
          {form.formError}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" asChild>
          <Link href="/prescriptions?tab=templates">Cancel</Link>
        </Button>
        <SubmitButton variant="brand" pending={form.pending}>
          {template ? "Save changes" : "Save template"}
        </SubmitButton>
      </div>
    </Form>
  );
}
