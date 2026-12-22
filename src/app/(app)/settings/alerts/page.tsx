import type { Metadata } from "next";
import { can, getSettings, requireUser } from "@/server/auth";
import { NoAccess } from "@/components/no-access";
import { STAFF_ALERT_KEYS, STAFF_ALERTS } from "@/lib/notifications";
import { permissionsByRole, ROLE_LABELS, ROLES } from "@/lib/permissions";
import { formatList } from "@/lib/utils";
import { SettingsHeader } from "../settings-header";
import { AlertsForm } from "./alerts-form";

export const metadata: Metadata = { title: "Staff alerts" };

export default async function AlertSettingsPage() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) return <NoAccess what="the clinic's settings" />;
  const settings = await getSettings();
  const byRole = permissionsByRole(settings.rolePermissions);
  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader title="Staff alerts" description="What appears under the bell. Each alert goes to the people whose role covers that work." />
      <AlertsForm
        enabled={settings.staffAlerts}
        alerts={STAFF_ALERT_KEYS.map((key) => ({
          key,
          label: STAFF_ALERTS[key].label,
          description: STAFF_ALERTS[key].description,
          recipients: formatList(ROLES.filter((role) => byRole[role].includes(STAFF_ALERTS[key].permission)).map((role) => ROLE_LABELS[role])),
        }))}
      />
    </div>
  );
}
