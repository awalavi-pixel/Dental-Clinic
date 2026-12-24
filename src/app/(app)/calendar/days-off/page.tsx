import type { Metadata } from "next";
import Link from "@/components/link";
import { CalendarOff } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { listBookableDentists } from "@/server/services/appointments";
import { listComingDaysOff } from "@/server/services/days-off";
import { EmptyState } from "@/components/empty-state";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { Card } from "@/components/ui/card";
import { daysBetween, formatClock, formatDate, formatRange, formatWorkingDays, today as todayIn } from "@/lib/dates";
import { filteredHref } from "@/lib/search-params";
import { pluralize } from "@/lib/utils";
import { DayOffEditor, RemoveDayOffButton } from "./day-off-editor";

export const metadata: Metadata = { title: "Days off" };

export default async function DaysOffPage() {
  const user = await requireUser();
  if (!can(user, "appointments.view")) return <NoAccess what="the calendar" />;
  const settings = await getSettings();
  const today = todayIn(settings.timezone);
  const [daysOff, dentists] = await Promise.all([listComingDaysOff(today, settings.timezone), listBookableDentists()]);
  const canManage = can(user, "appointments.manage");
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow={
          <Link href="/calendar" className="hover:text-foreground">
            Calendar
          </Link>
        }
        title="Days off"
        description={`Holidays of the clinic and dentists' leave. Regular hours: ${formatWorkingDays(settings.workingDays)}, ${formatClock(settings.openingTime)} – ${formatClock(settings.closingTime)}.`}
        actions={canManage && <DayOffEditor dentists={dentists} />}
      />
      <Card className="overflow-hidden">
        {daysOff.length === 0 ? (
          <EmptyState icon={CalendarOff} title="No days off planned" description="Enter public holidays and dentists' leave here. The calendar shows them, and nobody is booked on these days by mistake." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>When</TH>
                <TH>Who</TH>
                <TH>Reason</TH>
                <TH>Booked on these days</TH>
                {canManage && <TH />}
              </TR>
            </THead>
            <TBody>
              {daysOff.map((d) => (
                <TR key={d.id}>
                  <TD>
                    <p className="font-medium">{formatRange(d)}</p>
                    <p className="text-xs text-muted-foreground">{d.from === d.to ? formatDate(d.from, "weekdayLong") : pluralize(daysBetween(d.from, d.to) + 1, "day")}</p>
                  </TD>
                  <TD>{d.dentistName ?? "Whole clinic"}</TD>
                  <TD className="whitespace-normal">{d.reason}</TD>
                  <TD>
                    {d.booked ? (
                      <Link href={filteredHref("/appointments", { from: d.from < today ? today : d.from, to: d.to, dentist: d.dentistId ?? undefined, status: "open" })} className="font-medium text-warning hover:underline">
                        {pluralize(d.booked, "appointment")} to move
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">Nobody</span>
                    )}
                  </TD>
                  {canManage && (
                    <TD className="text-right">
                      <DayOffEditor dentists={dentists} dayOff={d} />
                      <RemoveDayOffButton dayOff={d} />
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
