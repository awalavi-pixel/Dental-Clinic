import { renderToBuffer } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import { PrescriptionDocument } from "@/server/pdf/prescription-document";

/** A prescription as it is printed, with the given advice. */
const print = (advice: string) =>
  renderToBuffer(
    PrescriptionDocument({
      settings: { name: "Test Clinic", address: "C-1", phone: "0334-3538315" } as never,
      prescription: {
        rxNumber: "RX-000001",
        issuedOn: "2026-12-22",
        advice,
        patient: { fullName: "Test Patient", patientCode: "ADC-000001", gender: "female" },
        dentist: { fullName: "Dr. Test" },
        items: [{ id: "1", medicine: "Mouthwash", dosage: "10 ml", frequency: "Twice a day", duration: "5 days", instructions: "Do not swallow" }],
      } as never,
    }),
  );

describe("printed documents", () => {
  it("carry their own font when there is Urdu to print", async () => {
    expect((await print("نمکین پانی سے غرارے کریں")).includes("Vazirmatn")).toBe(true);
    expect((await print("Rinse with salt water")).includes("Vazirmatn")).toBe(false);
  });
});
