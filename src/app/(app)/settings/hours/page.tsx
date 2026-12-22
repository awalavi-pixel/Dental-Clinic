import type { Metadata } from "next";
import { can, getSettings, requireUser } from "@/server/auth";
import { NoAccess } from "@/components/no-access";
import { SettingsHeader } from "../settings-header";
import { HoursForm } from "./hours-form";

export const metadata: Metadata = { title: "Hours & booking" };

export default async function HoursPage() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) return <NoAccess what="the clinic's settings" />;
  const s = await getSettings();
  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader title="Hours & booking" description="When the clinic is open and how appointments are offered. Appointments already booked stay as they are." />
      <HoursForm
        timezone={s.timezone}
        defaults={{
          openingTime: s.openingTime,
          closingTime: s.closingTime,
          workingDays: s.workingDays,
          slotMinutes: s.slotMinutes,
          defaultAppointmentMinutes: s.defaultAppointmentMinutes,
          inactivePatientMonths: s.inactivePatientMonths,
        }}
      />
    </div>
  );
}
