import { MessagesSquare } from "lucide-react";
import { listPatientCommunications } from "@/server/services/communications";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { commChannelLabels, commStatusMeta, communicationPurposeLabels } from "@/lib/labels";
import { formatDateTime } from "@/lib/dates";
import { internationalNumber } from "@/lib/utils";
import { WhatsAppComposer } from "./whatsapp-composer";

export async function MessagesTab({ patientId, phone, timeZone }: { patientId: string; phone: string; timeZone: string }) {
  const messages = await listPatientCommunications(patientId);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card>
        {messages.length === 0 ? (
          <EmptyState icon={MessagesSquare} title="No messages yet" description="Reminders, follow-ups and WhatsApp chats opened from the app are recorded here." />
        ) : (
          <ul className="divide-y divide-border">
            {messages.map((m) => (
              <li key={m.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] font-medium">
                    {communicationPurposeLabels[m.purpose] ?? m.purpose} · {commChannelLabels[m.channel] ?? m.channel}
                  </p>
                  <StatusBadge meta={commStatusMeta} value={m.status} />
                </div>
                {m.body && <p className="mt-1.5 whitespace-pre-wrap text-[13px] text-muted-foreground">{m.body}</p>}
                {m.error && <p className="mt-1 text-xs text-danger">{m.error}</p>}
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {formatDateTime(m.createdAt, timeZone)} · {m.staffName ?? "Automatic"}
                  {m.status === "logged" && " · sent by staff from their own WhatsApp"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="h-fit">
        <CardContent className="pt-5">
          <WhatsAppComposer patientId={patientId} phoneDigits={internationalNumber(phone)} />
        </CardContent>
      </Card>
    </div>
  );
}
