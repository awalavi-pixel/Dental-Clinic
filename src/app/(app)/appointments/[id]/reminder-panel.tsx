"use client";
import { MessageCircle, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/components/form";
import { logPatientMessage, sendReminderAction } from "@/server/actions/appointments";

/**
 * Two honest ways to remind a patient: send through the configured provider (WhatsApp Cloud API or
 * SMS), or open a WhatsApp chat with the message pre-filled for staff to send themselves.
 */
export function ReminderButtons({
  appointmentId,
  patientId,
  chatUrl,
  message,
  providerReady,
  channelLabel,
}: {
  appointmentId: string;
  patientId: string;
  chatUrl: string;
  message: string;
  providerReady: boolean;
  channelLabel: string;
}) {
  const send = useAction(sendReminderAction);
  const log = useAction(logPatientMessage, { toastSuccess: false });
  return (
    <div className="flex flex-wrap gap-2">
      {providerReady && (
        <Button size="sm" variant="brand" disabled={send.pending} onClick={() => send.execute(appointmentId)}>
          <Send /> Send reminder by {channelLabel}
        </Button>
      )}
      <Button size="sm" variant="outline" asChild>
        <a
          href={chatUrl}
          target="_blank"
          rel="noreferrer"
          onClick={() => log.execute({ patientId, appointmentId, channel: "whatsapp", purpose: "appointment_reminder", body: message })}
        >
          <MessageCircle /> Open WhatsApp chat
        </a>
      </Button>
    </div>
  );
}
