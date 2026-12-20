"use client";
import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Field, useAction } from "@/components/form";
import { logPatientMessage } from "@/server/actions/appointments";

/** Opens a WhatsApp chat with the message pre-filled; staff send it from their own WhatsApp. */
export function WhatsAppComposer({ patientId, phoneDigits }: { patientId: string; phoneDigits: string }) {
  const [text, setText] = useState("");
  const log = useAction(logPatientMessage, { toastSuccess: false, onSuccess: () => setText("") });
  return (
    <div className="space-y-3">
      <Field label="WhatsApp message" htmlFor="wa-text" hint="Opens WhatsApp with this text; the message is logged here.">
        <Textarea id="wa-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message…" />
      </Field>
      {text.trim() ? (
        <Button variant="brand" className="w-full" asChild>
          <a
            href={`https://wa.me/${phoneDigits}?text=${encodeURIComponent(text.trim())}`}
            target="_blank"
            rel="noreferrer"
            onClick={() => log.execute({ patientId, channel: "whatsapp", purpose: "general", body: text.trim() })}
          >
            <MessageCircle /> Open in WhatsApp
          </a>
        </Button>
      ) : (
        <Button variant="brand" className="w-full" disabled>
          <MessageCircle /> Open in WhatsApp
        </Button>
      )}
    </div>
  );
}
