import type { Metadata } from "next";
import { can, getSettings, requireUser } from "@/server/auth";
import { messagingStatus } from "@/server/messaging";
import { listDentists } from "@/server/services/patients";
import { countUnsentReminders } from "@/server/services/reminders";
import { Alert } from "@/components/alert";
import { NoAccess } from "@/components/no-access";
import { addDays, addMonths, formatDate, today } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { formatCode, REMINDER_CHANNELS, type ReminderChannel } from "@/lib/settings";
import { pluralize } from "@/lib/utils";
import { SettingsHeader } from "../settings-header";
import { RemindersForm } from "./reminders-form";
import { TemplatesForm } from "./templates-form";

export const metadata: Metadata = { title: "Messages & reminders" };

export default async function MessageSettingsPage() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) return <NoAccess what="the clinic's settings" />;
  const [s, dentists, unsent] = await Promise.all([getSettings(), listDentists(), countUnsentReminders()]);
  const status = messagingStatus();
  const channel = REMINDER_CHANNELS.find((c) => c === s.reminderChannel) as ReminderChannel;
  const nextWeek = formatDate(addDays(today(s.timezone), 7), "long");
  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader title="Messages & reminders" description="Automatic appointment reminders, and the texts staff send to patients." />
      <div className="space-y-6">
        {status.error && (
          <Alert variant="danger" title="Sending is not set up correctly">
            {status.error}
          </Alert>
        )}
        {s.remindersEnabled && !status.error && !status[channel] && (
          <Alert variant="danger" title="Reminders are not being sent">
            Automatic reminders are on, but {channel === "sms" ? "SMS" : "WhatsApp"} sending is no longer configured on the server. See the README (Reminders).
          </Alert>
        )}
        {unsent > 0 && (
          <Alert variant="warning" title={`${pluralize(unsent, "reminder")} waiting past ${unsent === 1 ? "its" : "their"} time`}>
            Reminders go out when the scheduler calls the app every few minutes, and it has not. See the README (Reminders).
          </Alert>
        )}
        <RemindersForm status={status} defaults={{ remindersEnabled: s.remindersEnabled, reminderChannel: channel, reminderOffsetsMinutes: s.reminderOffsetsMinutes }} />
        <TemplatesForm
          defaults={{
            whatsappReminderTemplate: s.whatsappReminderTemplate,
            whatsappFollowUpTemplate: s.whatsappFollowUpTemplate,
            whatsappPaymentTemplate: s.whatsappPaymentTemplate,
            whatsappLabTemplate: s.whatsappLabTemplate,
            whatsappRecallTemplate: s.whatsappRecallTemplate,
          }}
          example={{
            patient: "Ayesha Khan",
            clinic: s.name,
            date: nextWeek,
            time: "5:30 PM",
            dentist: dentists[0]?.fullName ?? "Dr. Sana Malik",
            phone: s.phone,
            reason: "Six-month check-up",
            amount: formatMoney("2500.00", s.currency),
            invoice: formatCode(s.invoicePrefix, 125, s.invoicePadding),
            work: "crown",
            last_visit: formatDate(addMonths(today(s.timezone), -s.inactivePatientMonths)),
          }}
        />
      </div>
    </div>
  );
}
