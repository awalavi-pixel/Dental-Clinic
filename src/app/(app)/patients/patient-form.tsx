"use client";
import Link from "@/components/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { TriangleAlert, ExternalLink } from "lucide-react";
import { Field, Form, FormSection, SubmitButton, useActionForm } from "@/components/form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { PatientPicker, type PickedPatient } from "@/components/patient-picker";
import { serverAnswer } from "@/components/server-answer";
import { BLOOD_GROUPS, MEDICAL_CONDITIONS, patientCategoryLabels, registrationSourceLabels } from "@/lib/labels";
import { ageOn, formatDate } from "@/lib/dates";
import { checkDuplicates, registerPatient, savePatient } from "@/server/actions/patients";
import type { DuplicateCandidate } from "@/server/services/patients";
import type { ActionResult } from "@/lib/action-result";

export type PatientFormDefaults = {
  id?: string;
  fullName?: string;
  gender?: string | null;
  dateOfBirth?: string | null;
  dobEstimated?: boolean;
  phone?: string;
  whatsapp?: string | null;
  email?: string | null;
  cnic?: string | null;
  address?: string | null;
  city?: string | null;
  guardianName?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  emergencyContactRelation?: string | null;
  registrationDate: string;
  category?: string;
  referredBy?: PickedPatient | null;
  referredByName?: string | null;
  registrationSource?: string;
  assignedDentistId?: string | null;
  status?: string;
  inactiveReason?: string | null;
  internalNotes?: string | null;
  medical?: {
    conditions: string[];
    allergies: string | null;
    currentMedications: string | null;
    previousDentalProcedures: string | null;
    bloodGroup: string | null;
    medicalAlerts: string | null;
    specialPrecautions: string | null;
    notes: string | null;
  } | null;
};

export function PatientForm({
  mode,
  defaults,
  dentists,
  showMedical,
  today,
}: {
  mode: "create" | "edit";
  defaults: PatientFormDefaults;
  dentists: { id: string; fullName: string }[];
  showMedical: boolean;
  today: string;
}) {
  const action: (formData: FormData) => Promise<ActionResult<{ duplicates: DuplicateCandidate[] }>> =
    mode === "create" ? registerPatient : savePatient.bind(null, defaults.id!);
  const form = useActionForm(action);
  const [dob, setDob] = useState(defaults.dobEstimated ? "" : (defaults.dateOfBirth ?? ""));
  const [sameWhatsapp, setSameWhatsapp] = useState(mode === "create" || (!!defaults.whatsapp && defaults.whatsapp === defaults.phone));
  const [referrer, setReferrer] = useState<PickedPatient | null>(defaults.referredBy ?? null);
  const [status, setStatus] = useState(defaults.status ?? "active");
  const [liveDuplicates, setLiveDuplicates] = useState<DuplicateCandidate[]>([]);
  const [, startCheck] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  const runDuplicateCheck = () => {
    const f = formRef.current;
    if (!f) return;
    const data = new FormData(f);
    const probe = {
      fullName: String(data.get("fullName") ?? ""),
      phone: String(data.get("phone") ?? ""),
      whatsapp: sameWhatsapp ? "" : String(data.get("whatsapp") ?? ""),
      email: String(data.get("email") ?? ""),
      cnic: String(data.get("cnic") ?? ""),
      excludeId: defaults.id,
    };
    if (!probe.fullName && !probe.phone && !probe.email && !probe.cnic) return;
    startCheck(async () => {
      const found = await serverAnswer(checkDuplicates(probe));
      if (found) setLiveDuplicates(found);
    });
  };

  // Duplicates found when submitting block registration until staff confirm; live ones only inform.
  const blockingDuplicates = form.failureData?.duplicates ?? [];
  const duplicatesRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (form.failureData?.duplicates.length) duplicatesRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [form.failureData]);
  const age = dob ? ageOn(dob, today) : null;
  const conditions = new Set(defaults.medical?.conditions ?? []);

  return (
    <Form
      ref={formRef}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        if (sameWhatsapp) data.set("whatsapp", String(data.get("phone") ?? ""));
        form.submit(data);
      }}
      className="space-y-6"
    >
      {liveDuplicates.length > 0 && blockingDuplicates.length === 0 && <DuplicatePanel duplicates={liveDuplicates} blocking={false} />}

      <div className="rounded-xl border border-border bg-card p-5 shadow-card sm:p-6">
        <FormSection title="Personal information" description="Only the name and phone number are required.">
          <Field label="Full name" htmlFor="fullName" required error={form.error("fullName")} className="sm:col-span-2">
            <Input id="fullName" name="fullName" defaultValue={defaults.fullName} autoFocus={mode === "create"} onBlur={runDuplicateCheck} autoComplete="off" />
          </Field>
          <Field label="Gender" htmlFor="gender" error={form.error("gender")}>
            <Select id="gender" name="gender" defaultValue={defaults.gender ?? ""}>
              <option value="">Not specified</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </Select>
          </Field>
          <div className="grid grid-cols-[1fr_96px] gap-3">
            <Field label="Date of birth" htmlFor="dateOfBirth" error={form.error("dateOfBirth")} hint={age !== null ? `Age ${age}` : undefined}>
              <Input id="dateOfBirth" name="dateOfBirth" type="date" max={today} value={dob} onChange={(e) => setDob(e.target.value)} />
            </Field>
            <Field label="or Age" htmlFor="ageYears" error={form.error("ageYears")}>
              <Input
                id="ageYears"
                name="ageYears"
                type="number"
                min={0}
                max={120}
                disabled={!!dob}
                defaultValue={defaults.dobEstimated && defaults.dateOfBirth ? ageOn(defaults.dateOfBirth, today) : undefined}
                placeholder="yrs"
              />
            </Field>
          </div>
          <Field label="Phone" htmlFor="phone" required error={form.error("phone")}>
            <Input id="phone" name="phone" type="tel" inputMode="tel" placeholder="03xx-xxxxxxx" defaultValue={defaults.phone} onBlur={runDuplicateCheck} />
          </Field>
          <Field label="WhatsApp" htmlFor="whatsapp" error={sameWhatsapp ? undefined : form.error("whatsapp")}>
            <Input
              id="whatsapp"
              name={sameWhatsapp ? undefined : "whatsapp"}
              type="tel"
              inputMode="tel"
              disabled={sameWhatsapp}
              placeholder={sameWhatsapp ? "Same as phone" : "03xx-xxxxxxx"}
              defaultValue={sameWhatsapp ? "" : (defaults.whatsapp ?? "")}
              onBlur={runDuplicateCheck}
            />
            <label className="mt-1 inline-flex items-center gap-2 text-xs text-muted-foreground">
              <Checkbox checked={sameWhatsapp} onChange={(e) => setSameWhatsapp(e.target.checked)} /> Same as phone number
            </label>
          </Field>
          <Field label="Email" htmlFor="email" error={form.error("email")}>
            <Input id="email" name="email" type="email" defaultValue={defaults.email ?? ""} onBlur={runDuplicateCheck} />
          </Field>
          <Field label="CNIC" htmlFor="cnic" error={form.error("cnic")}>
            <Input id="cnic" name="cnic" placeholder="42101-1234567-1" defaultValue={defaults.cnic ?? ""} onBlur={runDuplicateCheck} />
          </Field>
          <Field label="Address" htmlFor="address" error={form.error("address")} className="sm:col-span-2">
            <Input id="address" name="address" defaultValue={defaults.address ?? ""} />
          </Field>
          <Field label="City" htmlFor="city" error={form.error("city")}>
            <Input id="city" name="city" defaultValue={defaults.city ?? ""} />
          </Field>
          <Field label="Guardian (for children)" htmlFor="guardianName" error={form.error("guardianName")}>
            <Input id="guardianName" name="guardianName" placeholder="Parent or guardian name" defaultValue={defaults.guardianName ?? ""} />
          </Field>
        </FormSection>

        <FormSection title="Emergency contact">
          <Field label="Contact name" htmlFor="emergencyContactName" error={form.error("emergencyContactName")}>
            <Input id="emergencyContactName" name="emergencyContactName" defaultValue={defaults.emergencyContactName ?? ""} />
          </Field>
          <Field label="Relationship" htmlFor="emergencyContactRelation" error={form.error("emergencyContactRelation")}>
            <Input id="emergencyContactRelation" name="emergencyContactRelation" placeholder="e.g. Spouse, Father" defaultValue={defaults.emergencyContactRelation ?? ""} />
          </Field>
          <Field label="Contact phone" htmlFor="emergencyContactPhone" error={form.error("emergencyContactPhone")}>
            <Input id="emergencyContactPhone" name="emergencyContactPhone" type="tel" defaultValue={defaults.emergencyContactPhone ?? ""} />
          </Field>
        </FormSection>

        {showMedical && (
          <FormSection id="medical" title="Medical information" description="Shared with the treating dentist. Medical alerts are shown prominently on the patient's file.">
            <input type="hidden" name="medicalSection" value="1" />
            <div className="sm:col-span-2">
              <p className="mb-2 text-[13px] font-medium">Existing medical conditions</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-3">
                {MEDICAL_CONDITIONS.map((c) => (
                  <label key={c} className="inline-flex items-center gap-2 text-[13px]">
                    <Checkbox name="conditions" value={c} defaultChecked={conditions.has(c)} /> {c}
                  </label>
                ))}
              </div>
            </div>
            <Field label="Allergies" htmlFor="allergies" error={form.error("allergies")}>
              <Textarea id="allergies" name="allergies" rows={2} placeholder="e.g. Penicillin, latex" defaultValue={defaults.medical?.allergies ?? ""} />
            </Field>
            <Field label="Current medications" htmlFor="currentMedications" error={form.error("currentMedications")}>
              <Textarea id="currentMedications" name="currentMedications" rows={2} defaultValue={defaults.medical?.currentMedications ?? ""} />
            </Field>
            <Field label="Previous dental procedures" htmlFor="previousDentalProcedures" error={form.error("previousDentalProcedures")}>
              <Textarea id="previousDentalProcedures" name="previousDentalProcedures" rows={2} defaultValue={defaults.medical?.previousDentalProcedures ?? ""} />
            </Field>
            <Field label="Blood group" htmlFor="bloodGroup" error={form.error("bloodGroup")}>
              <Select id="bloodGroup" name="bloodGroup" defaultValue={defaults.medical?.bloodGroup ?? ""}>
                <option value="">Unknown</option>
                {BLOOD_GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Medical alerts" htmlFor="medicalAlerts" error={form.error("medicalAlerts")} hint="Shown in red on the patient's file">
              <Textarea id="medicalAlerts" name="medicalAlerts" rows={2} defaultValue={defaults.medical?.medicalAlerts ?? ""} />
            </Field>
            <Field label="Special precautions" htmlFor="specialPrecautions" error={form.error("specialPrecautions")}>
              <Textarea id="specialPrecautions" name="specialPrecautions" rows={2} defaultValue={defaults.medical?.specialPrecautions ?? ""} />
            </Field>
            <Field label="Other medical history" htmlFor="medicalNotes" error={form.error("notes")} className="sm:col-span-2">
              <Textarea id="medicalNotes" name="notes" rows={2} defaultValue={defaults.medical?.notes ?? ""} />
            </Field>
          </FormSection>
        )}

        <FormSection title="Administrative" description="How the patient found the clinic and who looks after them.">
          <Field label="Registration date" htmlFor="registrationDate" required error={form.error("registrationDate")} hint="Use an earlier date when entering existing paper records.">
            <Input id="registrationDate" name="registrationDate" type="date" max={today} defaultValue={defaults.registrationDate} />
          </Field>
          <Field label="Patient category" htmlFor="category" error={form.error("category")}>
            <Select id="category" name="category" defaultValue={defaults.category ?? "regular"}>
              {Object.entries(patientCategoryLabels).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Registration source" htmlFor="registrationSource" error={form.error("registrationSource")}>
            <Select id="registrationSource" name="registrationSource" defaultValue={defaults.registrationSource ?? "walk_in"}>
              {Object.entries(registrationSourceLabels).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Assigned dentist" htmlFor="assignedDentistId" error={form.error("assignedDentistId")}>
            <Select id="assignedDentistId" name="assignedDentistId" defaultValue={defaults.assignedDentistId ?? ""}>
              <option value="">Not assigned</option>
              {dentists.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fullName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Referred by (existing patient)" error={form.error("referredByPatientId")} className="sm:col-span-2">
            <PatientPicker name="referredByPatientId" value={referrer} onChange={setReferrer} placeholder="Search the referring patient (optional)" />
          </Field>
          {!referrer && (
            <Field label="Or referred by (name)" htmlFor="referredByName" error={form.error("referredByName")}>
              <Input id="referredByName" name="referredByName" placeholder="e.g. Dr. Khan, a friend" defaultValue={defaults.referredByName ?? ""} />
            </Field>
          )}
          {mode === "edit" && (
            <Field label="Status" htmlFor="status" error={form.error("status")}>
              <Select id="status" name="status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            </Field>
          )}
          {status === "inactive" && (
            <Field label="Why inactive" htmlFor="inactiveReason" error={form.error("inactiveReason")} hint="Booking a visit makes the patient active again.">
              <Input id="inactiveReason" name="inactiveReason" placeholder="e.g. Moved to another city" defaultValue={defaults.inactiveReason ?? ""} />
            </Field>
          )}
          <Field label="Internal notes" htmlFor="internalNotes" error={form.error("internalNotes")} className="sm:col-span-2">
            <Textarea id="internalNotes" name="internalNotes" rows={2} placeholder="Visible to clinic staff only" defaultValue={defaults.internalNotes ?? ""} />
          </Field>
        </FormSection>
      </div>

      {blockingDuplicates.length > 0 && (
        <div className="space-y-3" ref={duplicatesRef}>
          <DuplicatePanel duplicates={blockingDuplicates} blocking />
          <label className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-[13px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
            <Checkbox name="confirmDuplicate" className="mt-0.5" />
            <span>
              <span className="font-medium">I have checked these matches — this is a different person.</span> Register as a new patient anyway.
            </span>
          </label>
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <Button variant="outline" asChild>
          <Link href={mode === "edit" ? `/patients/${defaults.id}` : "/patients"}>Cancel</Link>
        </Button>
        <SubmitButton pending={form.pending} size="lg">
          {mode === "create" ? "Register patient" : "Save changes"}
        </SubmitButton>
      </div>
    </Form>
  );
}

function DuplicatePanel({ duplicates, blocking }: { duplicates: DuplicateCandidate[]; blocking: boolean }) {
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-50">
      <div className="flex items-center gap-2 text-[13px] font-semibold">
        <TriangleAlert className="size-4" />
        {blocking ? "Possible duplicate — please check before registering" : "Similar patients already registered"}
      </div>
      <ul className="mt-3 divide-y divide-amber-200/70 overflow-hidden rounded-lg border border-amber-200 bg-white/70 dark:divide-amber-500/20 dark:border-amber-500/20 dark:bg-transparent">
        {duplicates.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-[13px]">
            <span className="font-medium">{d.fullName}</span>
            <span className="text-amber-800/80 dark:text-amber-100/70">
              {d.patientCode} · {d.phone} · registered {formatDate(d.registrationDate)}
            </span>
            <span className="text-xs font-medium">{d.reasons.join(", ")}</span>
            <Link href={`/patients/${d.id}`} target="_blank" className="ml-auto inline-flex items-center gap-1 text-xs font-medium underline-offset-2 hover:underline">
              Open <ExternalLink className="size-3" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
