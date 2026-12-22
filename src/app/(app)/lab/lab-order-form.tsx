"use client";
import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Field, Form, SubmitButton, useSubmit } from "@/components/form";
import type { ToothState } from "@/components/dental-chart";
import { TeethPicker } from "@/components/teeth-picker";
import { createLabOrderAction, updateLabOrderAction } from "@/server/actions/lab";
import type { LabOrderEditFormInput } from "@/server/services/lab";
import { addDays } from "@/lib/dates";
import { USUAL_LAB_WORK, USUAL_SHADES } from "@/lib/lab";
import type { Dentition, ToothNotation } from "@/lib/teeth";
import { cn } from "@/lib/utils";

type Option = { id: string; name: string };

type Props = {
  /** The order to change; without it a new one is made. */
  orderId?: string;
  patient: { id: string; fullName: string; patientCode: string; summary: string };
  defaults: LabOrderEditFormInput;
  dentists: Option[];
  laboratories: Option[];
  chart?: Record<string, ToothState>;
  notation: ToothNotation;
  defaultDentition: Dentition;
  today: string;
};

const DUE_PRESETS = [
  { label: "5 days", days: 5 },
  { label: "1 week", days: 7 },
  { label: "10 days", days: 10 },
  { label: "2 weeks", days: 14 },
];

export function LabOrderForm({ orderId, patient, defaults, dentists, laboratories, chart, notation, defaultDentition, today }: Props) {
  const [order, setOrder] = useState(defaults);
  const set = (change: Partial<LabOrderEditFormInput>) => setOrder((current) => ({ ...current, ...change }));
  const form = useSubmit((input: LabOrderEditFormInput, submissionId: string) =>
    orderId ? updateLabOrderAction(orderId, input) : createLabOrderAction({ ...input, patientId: patient.id }, submissionId),
  );
  const text = (name: "work" | "shade" | "instructions" | "sentOn" | "dueOn" | "receivedOn" | "fittedOn") => ({
    id: `lab-${name}`,
    value: (order[name] as string | null) ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set({ [name]: e.target.value }),
  });

  return (
    <Form
      className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]"
      onSubmit={(e) => {
        e.preventDefault();
        form.submit(order);
      }}
    >
      <Card>
        <CardHeader>
          <div>
            <CardTitle>What the laboratory makes</CardTitle>
            <CardDescription>All of it is printed on the slip that goes out with the impression.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
          <Field label="Work" htmlFor="lab-work" required error={form.error("work")}>
            <Input {...text("work")} list="lab-usual-work" placeholder="e.g. Zirconia crown" autoFocus={!orderId} />
          </Field>
          <Field label="Shade" htmlFor="lab-shade" error={form.error("shade")}>
            <Input {...text("shade")} list="lab-usual-shades" placeholder="e.g. A2" />
          </Field>
          <Field label="Teeth" error={form.error("teeth")} className="sm:col-span-2">
            <TeethPicker value={order.teeth} onChange={(teeth) => set({ teeth })} chart={chart} notation={notation} defaultDentition={defaultDentition} />
          </Field>
          <Field label="Instructions for the laboratory" htmlFor="lab-instructions" error={form.error("instructions")} className="sm:col-span-2">
            <Textarea {...text("instructions")} rows={6} placeholder="Material, margins, contacts, bite, what is enclosed" />
          </Field>
          <datalist id="lab-usual-work">
            {USUAL_LAB_WORK.map((work) => (
              <option key={work} value={work} />
            ))}
          </datalist>
          <datalist id="lab-usual-shades">
            {USUAL_SHADES.map((shade) => (
              <option key={shade} value={shade} />
            ))}
          </datalist>
        </CardContent>
      </Card>

      <Card className="xl:sticky xl:top-20">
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
          <Field label="Laboratory" htmlFor="lab-supplier" required error={form.error("supplierId")} hint="Laboratories are kept with the suppliers, under Inventory">
            <Select id="lab-supplier" value={order.supplierId} onChange={(e) => set({ supplierId: e.target.value })}>
              <option value="">Select laboratory…</option>
              {laboratories.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Dentist" htmlFor="lab-dentist" required error={form.error("dentistId")}>
            <Select id="lab-dentist" value={order.dentistId} onChange={(e) => set({ dentistId: e.target.value })}>
              <option value="">Select dentist…</option>
              {dentists.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Sent on" htmlFor="lab-sentOn" required error={form.error("sentOn")}>
            <Input {...text("sentOn")} type="date" max={today} />
          </Field>
          <Field label="Expected back" htmlFor="lab-dueOn" required error={form.error("dueOn")}>
            <Input {...text("dueOn")} type="date" min={order.sentOn} />
          </Field>
          {!orderId && (
            <div className="-mt-2 flex flex-wrap gap-1.5">
              {DUE_PRESETS.map(({ label, days }) => {
                const date = addDays(today, days);
                return (
                  <Button key={label} variant="outline" size="xs" className={cn(order.dueOn === date && "border-brand text-brand")} onClick={() => set({ dueOn: date })}>
                    {label}
                  </Button>
                );
              })}
            </div>
          )}
          {orderId && (
            <>
              <Field label="Came back on" htmlFor="lab-receivedOn" error={form.error("receivedOn")} hint="Empty while it is at the laboratory">
                <Input {...text("receivedOn")} type="date" min={order.sentOn} max={today} />
              </Field>
              <Field label="Fitted on" htmlFor="lab-fittedOn" error={form.error("fittedOn")}>
                <Input {...text("fittedOn")} type="date" max={today} />
              </Field>
            </>
          )}
          <SubmitButton variant="brand" className="w-full" pending={form.pending}>
            {orderId ? "Save changes" : "Save order"}
          </SubmitButton>
        </CardContent>
      </Card>
    </Form>
  );
}
