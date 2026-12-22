"use client";
import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Plus, Trash2, TriangleAlert } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Label, Select, Textarea } from "@/components/ui/input";
import { FollowUpReasonInput } from "@/components/follow-up-reason";
import { Field, Form, SubmitButton, useSubmit } from "@/components/form";
import { TeethPicker } from "@/components/teeth-picker";
import type { ToothState } from "@/components/dental-chart";
import { recordTreatmentAction } from "@/server/actions/clinical";
import type { RecordFormInput } from "@/server/services/clinical";
import type { OpenPlanItem } from "@/server/services/treatment-plans";
import type { TreatmentOption } from "@/server/services/treatments";
import { addDays } from "@/lib/dates";
import { calculateInvoice, formatMoney, money, type DiscountInput } from "@/lib/money";
import { paymentMethodLabels, priorityMeta } from "@/lib/labels";
import { PRIORITIES, type PaymentMethod, type Priority } from "@/lib/billing";
import { formatTeeth, SURFACE_CONDITIONS, SURFACES, surfaceLabels, type Dentition, type ToothNotation } from "@/lib/teeth";
import { cn } from "@/lib/utils";
import { TreatmentSelect } from "@/components/treatment-select";

type DiscountKindValue = "" | "percent" | "fixed";

type Procedure = {
  key: number;
  treatmentId: string;
  planItemId: string;
  teeth: string[];
  surfaces: string[];
  status: "completed" | "in_progress";
  observations: string;
  procedureNotes: string;
  materials: string;
  quantity: string;
  quantityTouched: boolean;
  unitPrice: string;
  priceTouched: boolean;
  discountKind: DiscountKindValue;
  discountValue: string;
  notesOpen: boolean;
};

type Props = {
  patient: { id: string; fullName: string; patientCode: string; age: number | null; alerts: string | null; allergies: string | null; conditions: string[] };
  visit: { id: string; visitDate: string; status: "in_progress" | "completed" } | null;
  defaults: { dentistId: string; performedOn: string; reason: string; findings: string; diagnosis: string };
  today: string;
  dentists: { id: string; fullName: string }[];
  treatments: TreatmentOption[];
  planItems: OpenPlanItem[];
  initialPlanItemId: string | null;
  chart: Record<string, ToothState>;
  /** The patient's work that is back from the laboratory. */
  labWork: { id: string; name: string }[];
  notation: ToothNotation;
  defaultDentition: Dentition;
  billing: {
    canCreate: boolean;
    canReceive: boolean;
    methods: PaymentMethod[];
    authorizers: { id: string; fullName: string }[];
    defaultAuthorizerId: string;
    currency: string;
  };
};

const AMOUNT = /^\d{1,12}(\.\d{1,2})?$/;
const clean = (v: string) => v.replace(/,/g, "").trim();
const isAmount = (v: string) => AMOUNT.test(clean(v));

function discountOf(kind: DiscountKindValue, value: string): DiscountInput {
  if (!kind || !isAmount(value) || money(clean(value)).isZero()) return null;
  return { kind, value: clean(value) };
}

// Row keys are for React only: DOM ids use the row's position, which the server and the browser agree on.
let keySeq = 1;

export function RecordForm(props: Props) {
  const { patient, visit, treatments, planItems, billing, notation } = props;
  const byId = useMemo(() => new Map(treatments.map((t) => [t.id, t])), [treatments]);

  const priceOf = (treatmentId: string) => {
    const price = byId.get(treatmentId)?.standardPrice;
    return price ? money(price).toString() : "";
  };
  const fromPlanItem = (item: OpenPlanItem): Partial<Procedure> => ({
    planItemId: item.id,
    treatmentId: item.treatmentId ?? "",
    teeth: item.toothNumbers,
    quantity: "1",
    quantityTouched: true,
    unitPrice: money(item.estimatedCost).greaterThan(0) ? money(item.estimatedCost).toString() : priceOf(item.treatmentId ?? ""),
    priceTouched: true,
  });
  const blank = (): Procedure => ({
    key: keySeq++,
    treatmentId: "",
    planItemId: "",
    teeth: [],
    surfaces: [],
    status: "completed",
    observations: "",
    procedureNotes: "",
    materials: "",
    quantity: "1",
    quantityTouched: false,
    unitPrice: "",
    priceTouched: false,
    discountKind: "",
    discountValue: "",
    notesOpen: false,
  });

  const [dentistId, setDentistId] = useState(props.defaults.dentistId);
  const [performedOn, setPerformedOn] = useState(props.defaults.performedOn);
  const [reason, setReason] = useState(props.defaults.reason);
  const [findings, setFindings] = useState(props.defaults.findings);
  const [diagnosis, setDiagnosis] = useState(props.defaults.diagnosis);
  const [procedures, setProcedures] = useState<Procedure[]>(() => {
    const first = blank();
    const item = planItems.find((p) => p.id === props.initialPlanItemId);
    return [item ? { ...first, ...fromPlanItem(item) } : first];
  });

  const [invoice, setInvoice] = useState(billing.canCreate);
  const [invoiceDiscountKind, setInvoiceDiscountKind] = useState<DiscountKindValue>("");
  const [invoiceDiscountValue, setInvoiceDiscountValue] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [authorizerId, setAuthorizerId] = useState(billing.defaultAuthorizerId);
  const [received, setReceived] = useState("");
  const [method, setMethod] = useState<PaymentMethod>(billing.methods[0] ?? "cash");
  const [reference, setReference] = useState("");

  const [followUpOn, setFollowUpOn] = useState(false);
  const [followUpDate, setFollowUpDate] = useState(addDays(props.today, 7));
  const [followUpReason, setFollowUpReason] = useState("");
  const [followUpPriority, setFollowUpPriority] = useState<Priority>("normal");

  const backDated = performedOn < props.today;
  const visitOpen = !visit || visit.status === "in_progress";
  const [completeVisit, setCompleteVisit] = useState(true);
  const [fitted, setFitted] = useState<string[]>([]);

  const form = useSubmit(recordTreatmentAction);

  const update = (key: number, patch: Partial<Procedure>) =>
    setProcedures((list) =>
      list.map((p) => {
        if (p.key !== key) return p;
        const next = { ...p, ...patch };
        const treatment = byId.get(next.treatmentId);
        if (patch.treatmentId !== undefined) {
          if (!next.priceTouched) next.unitPrice = priceOf(next.treatmentId);
          if (!(treatment?.chartCondition && SURFACE_CONDITIONS.includes(treatment.chartCondition))) next.surfaces = [];
        }
        if ((patch.treatmentId !== undefined || patch.teeth !== undefined) && !next.quantityTouched) {
          next.quantity = String(treatment?.requiresTooth ? Math.max(1, next.teeth.length) : 1);
        }
        return next;
      }),
    );

  const calc = useMemo(() => {
    try {
      return {
        value: calculateInvoice(
          procedures.map((p) => ({
            quantity: Number(p.quantity),
            unitPrice: isAmount(p.unitPrice) ? clean(p.unitPrice) : "0",
            discount: discountOf(p.discountKind, p.discountValue),
          })),
          discountOf(invoiceDiscountKind, invoiceDiscountValue),
        ),
        error: null,
      };
    } catch (error) {
      return { value: null, error: (error as Error).message };
    }
  }, [procedures, invoiceDiscountKind, invoiceDiscountValue]);

  const hasDiscount = !!calc.value && calc.value.discountTotal.greaterThan(0);
  const receivedAmount = isAmount(received) ? money(clean(received)) : money(0);
  const balance = calc.value ? calc.value.total.minus(receivedAmount) : null;
  const firstTreatment = byId.get(procedures[0]?.treatmentId ?? "");
  const linkedPlanItems = new Set(procedures.map((p) => p.planItemId).filter(Boolean));
  const currency = billing.currency;

  const submit = () => {
    const input: RecordFormInput = {
      patientId: patient.id,
      visitId: visit?.id ?? null,
      dentistId,
      performedOn,
      reason,
      findings,
      diagnosis,
      procedures: procedures.map((p) => ({
        treatmentId: p.treatmentId,
        planItemId: p.planItemId,
        teeth: p.teeth,
        surfaces: p.surfaces as (typeof SURFACES)[number][],
        status: p.status,
        observations: p.observations,
        procedureNotes: p.procedureNotes,
        materials: p.materials,
        quantity: p.quantity,
        unitPrice: p.unitPrice,
        discountKind: p.discountKind,
        discountValue: p.discountValue,
      })),
      billing: invoice
        ? {
            invoiceDiscountKind,
            invoiceDiscountValue,
            discountReason,
            discountAuthorizedById: authorizerId,
            amountReceived: billing.canReceive ? received : "",
            paymentMethod: method,
            paymentReference: reference,
            notes: "",
          }
        : null,
      followUp: followUpOn ? { dueDate: followUpDate, reason: followUpReason || (firstTreatment ? `Review after ${firstTreatment.name}` : ""), priority: followUpPriority, notes: "" } : null,
      fittedLabOrders: fitted,
      completeVisit: visitOpen && (completeVisit || backDated),
    };
    form.submit(input);
  };

  return (
    <Form
      className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="min-w-0 space-y-6">
        <PatientBanner patient={patient} />

        <Card>
          <CardHeader>
            <CardTitle>Visit</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label="Dentist" htmlFor="dentist" required error={form.error("dentistId")}>
              <Select id="dentist" value={dentistId} onChange={(e) => setDentistId(e.target.value)}>
                <option value="">Select dentist…</option>
                {props.dentists.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Treatment date" htmlFor="performedOn" required error={form.error("performedOn")} hint={visit ? "Date of the visit" : backDated ? "Past visits are saved as completed." : undefined}>
              <Input id="performedOn" type="date" value={performedOn} max={props.today} disabled={!!visit} onChange={(e) => setPerformedOn(e.target.value)} />
            </Field>
            <Field label="Chief complaint / reason for visit" htmlFor="reason" className="sm:col-span-2" error={form.error("reason")}>
              <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="As described by the patient" />
            </Field>
            <Field label="Clinical findings" htmlFor="findings" error={form.error("findings")}>
              <Textarea id="findings" rows={3} value={findings} onChange={(e) => setFindings(e.target.value)} placeholder="Examination findings recorded by the dentist" />
            </Field>
            <Field label="Diagnosis" htmlFor="diagnosis" error={form.error("diagnosis")} hint="Entered by the dentist; the system does not suggest diagnoses.">
              <Textarea id="diagnosis" rows={3} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
            </Field>
          </CardContent>
        </Card>

        {procedures.map((p, index) => {
          const treatment = byId.get(p.treatmentId);
          const surfaceTreatment = !!treatment?.chartCondition && SURFACE_CONDITIONS.includes(treatment.chartCondition);
          const line = calc.value?.lines[index];
          const err = (field: string) => form.error(`procedures.${index}.${field}`);
          const availablePlanItems = planItems.filter((item) => item.id === p.planItemId || !linkedPlanItems.has(item.id));
          return (
            <Card key={p.key}>
              <CardHeader className="flex flex-row items-center justify-between gap-3">
                <CardTitle>Procedure {procedures.length > 1 ? index + 1 : ""}</CardTitle>
                {procedures.length > 1 && (
                  <Button variant="ghost" size="sm" onClick={() => setProcedures((list) => list.filter((x) => x.key !== p.key))}>
                    <Trash2 /> Remove
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                {availablePlanItems.length > 0 && (
                  <Field label="From treatment plan" htmlFor={`plan-${index}`} hint="Linking marks the planned procedure as done.">
                    <Select
                      id={`plan-${index}`}
                      value={p.planItemId}
                      onChange={(e) => {
                        const item = planItems.find((x) => x.id === e.target.value);
                        update(p.key, item ? fromPlanItem(item) : { planItemId: "" });
                      }}
                    >
                      <option value="">Not part of a plan</option>
                      {availablePlanItems.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.planTitle}: {item.description}
                          {item.toothNumbers.length ? ` (tooth ${formatTeeth(item.toothNumbers, notation)})` : ""}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
                  <Field label="Treatment" htmlFor={`t-${index}`} required error={err("treatmentId")}>
                    <TreatmentSelect id={`t-${index}`} treatments={treatments} value={p.treatmentId} onChange={(id) => update(p.key, { treatmentId: id })} />
                  </Field>
                  <Field label="Status" htmlFor={`s-${index}`}>
                    <Select id={`s-${index}`} value={p.status} onChange={(e) => update(p.key, { status: e.target.value as Procedure["status"] })}>
                      <option value="completed">Completed today</option>
                      <option value="in_progress">In progress (more visits)</option>
                    </Select>
                  </Field>
                </div>
                <Field
                  label={treatment?.requiresTooth ? "Tooth" : "Tooth (optional)"}
                  required={treatment?.requiresTooth}
                  error={err("teeth")}
                  hint={treatment?.chartCondition && p.status === "completed" ? "The dental chart is updated when this is saved." : undefined}
                >
                  <TeethPicker value={p.teeth} onChange={(teeth) => update(p.key, { teeth })} chart={props.chart} notation={notation} defaultDentition={props.defaultDentition} />
                </Field>
                {surfaceTreatment && p.teeth.length > 0 && (
                  <Field label="Surfaces" hint="Applied to every selected tooth.">
                    <div className="flex flex-wrap gap-1.5">
                      {SURFACES.map((s) => {
                        const on = p.surfaces.includes(s);
                        return (
                          <button
                            key={s}
                            type="button"
                            title={surfaceLabels[s]}
                            aria-pressed={on}
                            onClick={() => update(p.key, { surfaces: on ? p.surfaces.filter((x) => x !== s) : [...p.surfaces, s] })}
                            className={cn(
                              "h-8 w-9 rounded-md border text-xs font-semibold transition-colors",
                              on ? "border-brand bg-brand text-brand-foreground" : "border-border bg-card text-muted-foreground hover:bg-accent",
                            )}
                          >
                            {s}
                          </button>
                        );
                      })}
                    </div>
                  </Field>
                )}

                <div className="grid gap-4 sm:grid-cols-[90px_minmax(0,1fr)_minmax(0,1.2fr)_120px]">
                  <Field label="Qty" htmlFor={`q-${index}`} error={err("quantity")}>
                    <Input id={`q-${index}`} inputMode="numeric" value={p.quantity} onChange={(e) => update(p.key, { quantity: e.target.value, quantityTouched: true })} />
                  </Field>
                  <Field label={`Price (${currency})`} htmlFor={`p-${index}`} required error={err("unitPrice")} hint={treatment && !treatment.standardPrice ? "No catalogue price set" : undefined}>
                    <Input id={`p-${index}`} inputMode="decimal" value={p.unitPrice} onChange={(e) => update(p.key, { unitPrice: e.target.value, priceTouched: true })} />
                  </Field>
                  <Field label="Discount" htmlFor={`dk-${index}`} error={err("discountValue")}>
                    <div className="flex gap-2">
                      <Select id={`dk-${index}`} value={p.discountKind} onChange={(e) => update(p.key, { discountKind: e.target.value as DiscountKindValue })} className="w-24">
                        <option value="">None</option>
                        <option value="percent">%</option>
                        <option value="fixed">{currency}</option>
                      </Select>
                      <Input
                        aria-label="Discount amount"
                        inputMode="decimal"
                        value={p.discountValue}
                        disabled={!p.discountKind}
                        onChange={(e) => update(p.key, { discountValue: e.target.value })}
                        placeholder={p.discountKind === "percent" ? "e.g. 10" : ""}
                      />
                    </div>
                  </Field>
                  <div className="flex flex-col gap-1.5">
                    <Label>Line total</Label>
                    <p className="flex h-9 items-center justify-end text-sm font-semibold tabular-nums">{line ? formatMoney(line.net, currency) : "—"}</p>
                  </div>
                </div>

                <button type="button" onClick={() => update(p.key, { notesOpen: !p.notesOpen })} className="inline-flex items-center gap-1 text-[13px] font-medium text-brand">
                  {p.notesOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                  Clinical notes {p.observations || p.procedureNotes || p.materials ? "(added)" : "(optional)"}
                </button>
                {p.notesOpen && (
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field label="Observations" htmlFor={`o-${index}`} error={err("observations")}>
                      <Textarea id={`o-${index}`} rows={3} value={p.observations} onChange={(e) => update(p.key, { observations: e.target.value })} />
                    </Field>
                    <Field label="Procedure notes" htmlFor={`n-${index}`} error={err("procedureNotes")}>
                      <Textarea id={`n-${index}`} rows={3} value={p.procedureNotes} onChange={(e) => update(p.key, { procedureNotes: e.target.value })} />
                    </Field>
                    <Field label="Materials used" htmlFor={`m-${index}`} error={err("materials")}>
                      <Textarea id={`m-${index}`} rows={3} value={p.materials} onChange={(e) => update(p.key, { materials: e.target.value })} />
                    </Field>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
        <div className="flex items-center justify-between">
          <Button variant="outline" onClick={() => setProcedures((list) => [...list, blank()])} disabled={procedures.length >= 20}>
            <Plus /> Add another procedure
          </Button>
          {form.error("procedures") && <p className="text-xs text-danger">{form.error("procedures")}</p>}
        </div>

        <Card>
          <CardHeader>
            <label className="flex cursor-pointer items-center gap-2.5">
              <Checkbox checked={followUpOn} onChange={(e) => setFollowUpOn(e.target.checked)} />
              <span className="text-[15px] font-semibold">Schedule a follow-up</span>
            </label>
          </CardHeader>
          {followUpOn && (
            <CardContent className="grid gap-4 sm:grid-cols-[180px_160px_minmax(0,1fr)]">
              <Field label="Due date" htmlFor="fu-date" required error={form.error("followUp.dueDate")}>
                <Input id="fu-date" type="date" min={props.today} value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} />
              </Field>
              <Field label="Priority" htmlFor="fu-priority">
                <Select id="fu-priority" value={followUpPriority} onChange={(e) => setFollowUpPriority(e.target.value as Priority)}>
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {priorityMeta[p].label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reason" htmlFor="fu-reason" error={form.error("followUp.reason")}>
                <FollowUpReasonInput id="fu-reason" value={followUpReason} onChange={setFollowUpReason} placeholder={firstTreatment ? `Review after ${firstTreatment.name}` : "e.g. Root canal review"} />
              </Field>
            </CardContent>
          )}
        </Card>
      </div>

      <div className="space-y-4 xl:sticky xl:top-20">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Billing</CardTitle>
            {billing.canCreate && (
              <label className="flex cursor-pointer items-center gap-2 text-[13px]">
                <Checkbox checked={invoice} onChange={(e) => setInvoice(e.target.checked)} />
                Create invoice
              </label>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {!billing.canCreate && <p className="text-[13px] text-muted-foreground">Reception will invoice these treatments; they are marked as not invoiced until then.</p>}
            {billing.canCreate && !invoice && <p className="text-[13px] text-muted-foreground">No invoice now. The treatments are marked as not invoiced and can be billed later.</p>}
            {invoice && (
              <>
                <dl className="space-y-1.5 text-[13px]">
                  <Row label="Subtotal" value={calc.value ? formatMoney(calc.value.subtotal, currency) : "—"} />
                  {calc.value && calc.value.itemDiscountTotal.greaterThan(0) && <Row label="Item discounts" value={`− ${formatMoney(calc.value.itemDiscountTotal, currency)}`} />}
                </dl>
                <Field label="Invoice discount" htmlFor="inv-dk" error={form.error("billing.invoiceDiscountValue")}>
                  <div className="flex gap-2">
                    <Select id="inv-dk" value={invoiceDiscountKind} onChange={(e) => setInvoiceDiscountKind(e.target.value as DiscountKindValue)} className="w-24">
                      <option value="">None</option>
                      <option value="percent">%</option>
                      <option value="fixed">{currency}</option>
                    </Select>
                    <Input aria-label="Invoice discount amount" inputMode="decimal" value={invoiceDiscountValue} disabled={!invoiceDiscountKind} onChange={(e) => setInvoiceDiscountValue(e.target.value)} />
                  </div>
                </Field>
                {hasDiscount && (
                  <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-500/25 dark:bg-amber-500/10">
                    <Field label="Discount reason" htmlFor="d-reason" required error={form.error("billing.discountReason") ?? form.error("discountReason")}>
                      <Input id="d-reason" value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} placeholder="e.g. Staff family, follow-up courtesy" />
                    </Field>
                    <Field label="Authorised by" htmlFor="d-auth" required error={form.error("billing.discountAuthorizedById") ?? form.error("discountAuthorizedById")}>
                      <Select id="d-auth" value={authorizerId} onChange={(e) => setAuthorizerId(e.target.value)}>
                        <option value="">Select…</option>
                        {billing.authorizers.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.fullName}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                )}
                <div className="flex items-baseline justify-between border-t border-border pt-3">
                  <span className="text-[13px] font-medium">Total</span>
                  <span className="text-lg font-semibold tabular-nums">{calc.value ? formatMoney(calc.value.total, currency) : "—"}</span>
                </div>
                {calc.error && <p className="text-xs text-danger">{calc.error}</p>}

                {billing.canReceive && (
                  <div className="space-y-3 border-t border-border pt-3">
                    <Field label="Received now" htmlFor="received" error={form.error("billing.amountReceived")}>
                      <div className="flex gap-2">
                        <Input id="received" inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} placeholder="0" />
                        <Button variant="outline" onClick={() => calc.value && setReceived(calc.value.total.toString())} disabled={!calc.value}>
                          Full
                        </Button>
                      </div>
                    </Field>
                    {receivedAmount.greaterThan(0) && (
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="Method" htmlFor="method">
                          <Select id="method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                            {billing.methods.map((m) => (
                              <option key={m} value={m}>
                                {paymentMethodLabels[m]}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Reference" htmlFor="reference" error={form.error("billing.paymentReference")}>
                          <Input id="reference" value={reference} onChange={(e) => setReference(e.target.value)} placeholder={method === "cash" ? "Optional" : "Transaction ID"} />
                        </Field>
                      </div>
                    )}
                    <Row label="Balance due" value={balance ? formatMoney(balance, currency) : "—"} strong tone={balance && balance.greaterThan(0) ? "red" : undefined} />
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-4 pt-5">
            {props.labWork.map(({ id, name }) => (
              <label key={id} className="flex cursor-pointer items-start gap-2.5 text-[13px]">
                <Checkbox className="mt-0.5" checked={fitted.includes(id)} onChange={(e) => setFitted((ids) => (e.target.checked ? [...ids, id] : ids.filter((x) => x !== id)))} />
                <span>
                  <span className="font-medium">{name} fitted at this visit</span>
                  <span className="block text-muted-foreground">It is back from the laboratory.</span>
                </span>
              </label>
            ))}
            {visitOpen && !backDated && (
              <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
                <Checkbox className="mt-0.5" checked={completeVisit} onChange={(e) => setCompleteVisit(e.target.checked)} />
                <span>
                  <span className="font-medium">Check the patient out</span>
                  <span className="block text-muted-foreground">Completes the visit{visit ? " and its appointment" : ""}. Leave unticked to add more treatment later today.</span>
                </span>
              </label>
            )}
            {form.formError && (
              <p className="text-xs text-danger" role="alert">
                {form.formError}
              </p>
            )}
            <SubmitButton pending={form.pending} variant="brand" size="lg" className="w-full">
              Save treatment{invoice ? " & invoice" : ""}
            </SubmitButton>
          </CardContent>
        </Card>
      </div>
    </Form>
  );
}

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: "red" }) {
  return (
    <div className="flex items-baseline justify-between text-[13px]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("tabular-nums", strong && "font-semibold", tone === "red" && "text-danger")}>{value}</dd>
    </div>
  );
}

function PatientBanner({ patient }: { patient: Props["patient"] }) {
  const warnings = [patient.alerts && `Medical alert: ${patient.alerts}`, patient.allergies && `Allergies: ${patient.allergies}`].filter(Boolean) as string[];
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-card">
      <p className="text-[15px] font-semibold">
        {patient.fullName} <span className="ml-1 font-mono text-[13px] font-medium text-muted-foreground">{patient.patientCode}</span>
        {patient.age !== null && <span className="ml-2 text-[13px] font-normal text-muted-foreground">{patient.age} yrs</span>}
      </p>
      {patient.conditions.length > 0 && <p className="mt-1 text-[13px] text-muted-foreground">Medical history: {patient.conditions.join(", ")}</p>}
      {warnings.length > 0 && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <div className="space-y-0.5">
            {warnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
