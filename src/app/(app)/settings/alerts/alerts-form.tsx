"use client";
import { useActionForm } from "@/components/form";
import type { StaffAlert } from "@/lib/notifications";
import { updateAlertsAction } from "@/server/actions/settings";
import { CheckGroup, SettingsForm } from "../settings-form";

export function AlertsForm({ alerts, enabled }: { alerts: { key: StaffAlert; label: string; description: string; recipients: string }[]; enabled: StaffAlert[] }) {
  const form = useActionForm(updateAlertsAction);
  return (
    <SettingsForm form={form}>
      <CheckGroup
        name="staffAlerts"
        label="Alerts to send"
        columns="gap-y-4"
        defaultValue={enabled}
        error={form.error("staffAlerts")}
        options={alerts.map((a) => ({
          value: a.key,
          label: a.label,
          hint: (
            <>
              {a.description}
              <span className="block">Goes to: {a.recipients}</span>
            </>
          ),
        }))}
      />
    </SettingsForm>
  );
}
