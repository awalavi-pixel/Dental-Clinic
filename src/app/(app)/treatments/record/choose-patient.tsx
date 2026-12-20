"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field } from "@/components/form";
import { PatientPicker, type PickedPatient } from "@/components/patient-picker";

export function ChoosePatient() {
  const router = useRouter();
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  return (
    <Field label="Patient" hint="Search by name, patient ID or phone number.">
      <PatientPicker
        value={patient}
        autoFocus
        onChange={(p) => {
          setPatient(p);
          if (p) router.push(`/treatments/record?patient=${p.id}`);
        }}
      />
    </Field>
  );
}
