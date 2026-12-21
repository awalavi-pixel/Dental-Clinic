"use client";
import { Ban, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/components/form";
import { ReasonDialog } from "@/components/reason-dialog";
import { voidInvoiceAction, voidPaymentAction } from "@/server/actions/billing";
import { logPatientMessage } from "@/server/actions/appointments";

export function VoidInvoiceButton({ invoiceId, invoiceNumber }: { invoiceId: string; invoiceNumber: string }) {
  return (
    <ReasonDialog
      title={`Void ${invoiceNumber}`}
      description="The invoice stays on file, marked void with this reason. Its treatments can then be billed on a new invoice."
      confirmLabel="Void invoice"
      placeholder="e.g. Raised for the wrong patient"
      action={(reason) => voidInvoiceAction(invoiceId, reason)}
    >
      <Button variant="outline" size="sm">
        <Ban /> Void
      </Button>
    </ReasonDialog>
  );
}

export function VoidPaymentButton({ paymentId, label }: { paymentId: string; label: string }) {
  return (
    <ReasonDialog
      title={`Void ${label}`}
      description="Use this when a payment was recorded by mistake or the money was returned. The receipt stays on record, marked void, and the invoice balance is restored."
      confirmLabel="Void payment"
      placeholder="e.g. Entered twice by mistake"
      action={(reason) => voidPaymentAction(paymentId, reason)}
    >
      <Button variant="ghost" size="xs" className="text-danger hover:text-danger">
        Void
      </Button>
    </ReasonDialog>
  );
}

/** Opens WhatsApp with the payment reminder pre-filled; staff send it themselves and it is logged. */
export function PaymentReminderButton({
  patientId,
  invoiceId,
  chatUrl,
  message,
  compact = false,
}: {
  patientId: string;
  invoiceId?: string;
  chatUrl: string;
  message: string;
  compact?: boolean;
}) {
  const log = useAction(logPatientMessage, { toastSuccess: false });
  const onClick = () => log.execute({ patientId, invoiceId, channel: "whatsapp", purpose: "payment_reminder", body: message });
  return compact ? (
    <Button variant="ghost" size="icon" className="size-8" asChild>
      <a href={chatUrl} target="_blank" rel="noreferrer" onClick={onClick} title="Send payment reminder on WhatsApp" aria-label="Send payment reminder on WhatsApp">
        <MessageCircle />
      </a>
    </Button>
  ) : (
    <Button variant="outline" size="sm" className="w-full" asChild>
      <a href={chatUrl} target="_blank" rel="noreferrer" onClick={onClick}>
        <MessageCircle /> Send reminder on WhatsApp
      </a>
    </Button>
  );
}
