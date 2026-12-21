import { money } from "@/lib/money";

/** Invoice item values as the form edits them (strings, as typed). */
export type DiscountKindValue = "" | "percent" | "fixed";

export type InvoiceLineValue = {
  treatmentId: string;
  treatmentRecordId: string;
  description: string;
  teeth: string[];
  quantity: string;
  unitPrice: string;
  discountKind: DiscountKindValue;
  discountValue: string;
};

/** A recorded treatment that can be billed. */
export type RecordOption = { id: string; treatmentId: string | null; treatmentName: string; toothNumbers: string[]; performedOn: string; cost: string; dentistName: string };

/** A recorded treatment as an invoice item at its recorded cost. */
export function lineFromRecord(r: RecordOption): InvoiceLineValue {
  return {
    treatmentId: r.treatmentId ?? "",
    treatmentRecordId: r.id,
    description: r.treatmentName,
    teeth: r.toothNumbers,
    quantity: "1",
    unitPrice: money(r.cost).toString(),
    discountKind: "",
    discountValue: "",
  };
}
