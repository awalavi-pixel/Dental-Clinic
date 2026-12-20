"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field } from "@/components/form";
import { PatientPicker, type PickedPatient } from "@/components/patient-picker";

export function OpenChart() {
  const router = useRouter();
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  return (
    <Field label="Open a patient's dental chart" hint="Search by name, patient ID or phone number." className="max-w-xl">
      <PatientPicker
        value={patient}
        onChange={(p) => {
          setPatient(p);
          if (p) router.push(`/patients/${p.id}?tab=chart`);
        }}
      />
    </Field>
  );
}
