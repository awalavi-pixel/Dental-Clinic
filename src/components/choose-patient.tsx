"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field } from "./form";
import { PatientPicker, type PickedPatient } from "./patient-picker";

/** Picks a patient and opens `basePath?patient=<id>`, for screens that start from a patient. */
export function ChoosePatient({ basePath }: { basePath: string }) {
  const router = useRouter();
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  return (
    <Field label="Patient" hint="Search by name, patient ID or phone number.">
      <PatientPicker
        value={patient}
        autoFocus
        onChange={(p) => {
          setPatient(p);
          if (p) router.push(`${basePath}?patient=${p.id}`);
        }}
      />
    </Field>
  );
}
