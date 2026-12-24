"use client";
import Link from "@/components/link";
import { ArrowRight, Stethoscope } from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ActionableAppointment, RescheduleContext } from "@/lib/appointments";
import { appointmentStatusMeta } from "@/lib/labels";
import type { AppointmentRow } from "@/server/services/appointments";
import { AppointmentActionBar } from "../appointments/appointment-actions";

/** An appointment on the calendar. Choosing it shows who is coming and what can be done now, without leaving the calendar. */
export function CalendarEvent({
  row,
  starts,
  ends,
  actions,
  canRecord,
  className,
  style,
}: {
  row: AppointmentRow;
  starts: string;
  ends: string;
  /** For people who manage appointments. */
  actions: { appointment: ActionableAppointment; reschedule: RescheduleContext } | null;
  /** For people who record treatments. */
  canRecord: boolean;
  className: string;
  style: React.CSSProperties;
}) {
  const treatment = row.treatmentName ?? "Consultation";
  return (
    <Popover>
      <PopoverTrigger className={className} style={style} title={`${starts} ${row.patientName} · ${treatment} · ${row.dentistName}`}>
        <span className="block truncate font-semibold">{row.patientName}</span>
        <span className="block truncate opacity-80">
          {starts} · {treatment}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={12} aria-label={row.patientName} className="w-[340px] max-w-[calc(100vw-1.5rem)] space-y-3 p-4 text-[13px]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link href={`/patients/${row.patientId}`} className="text-[15px] font-semibold hover:text-brand">
              {row.patientName}
            </Link>
            <p className="text-muted-foreground">
              <span className="font-mono">{row.patientCode}</span> · <span className="whitespace-nowrap">{row.patientPhone}</span>
            </p>
          </div>
          <StatusBadge meta={appointmentStatusMeta} value={row.status} />
        </div>
        <div>
          <p className="font-medium">
            {starts} – {ends}
          </p>
          <p className="text-muted-foreground">
            {treatment} · {row.dentistName}
          </p>
          {row.notes && <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-muted-foreground">{row.notes}</p>}
        </div>
        {actions && <AppointmentActionBar {...actions} />}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <Link href={`/appointments/${row.id}`} className="inline-flex items-center gap-1.5 font-medium text-brand hover:underline">
            Open appointment <ArrowRight className="size-3.5" />
          </Link>
          {canRecord && (row.status === "arrived" || row.status === "in_treatment") && (
            <Button asChild size="sm" variant="secondary">
              <Link href={`/treatments/record?appointment=${row.id}`}>
                <Stethoscope /> Record treatment
              </Link>
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
