import type { Transaction } from "@/lib/db";
import { formSubmissions } from "@/lib/db/schema";

/**
 * Notes that a form was saved, inside the transaction that saves it. When the answer to staff gets lost on the
 * way, they send the form again: the same number is refused here, so a payment is never recorded twice.
 */
export async function claimSubmission(tx: Transaction, submissionId: string): Promise<void> {
  await tx.insert(formSubmissions).values({ id: submissionId });
}
