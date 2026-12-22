import { DueText } from "@/components/due-text";
import { StatusBadge } from "@/components/ui/badge";
import { formatDate, toZoned } from "@/lib/dates";
import { labStage, labStageMeta } from "@/lib/lab";
import type { PatientLabOrder } from "@/server/services/lab";

type Dates = Pick<PatientLabOrder, "dueOn" | "receivedOn" | "fittedOn" | "cancelledAt" | "cancelReason">;

/** Where a piece of work is, with the day that matters next. */
export function LabStatus({ order, today, timeZone }: { order: Dates; today: string; timeZone: string }) {
  const stage = labStage(order);
  return (
    <>
      <StatusBadge meta={labStageMeta} value={stage} />
      <span className="mt-1 block text-xs text-muted-foreground">
        {stage === "at_lab" && (
          <>
            Due {formatDate(order.dueOn)} · <DueText dueDate={order.dueOn} today={today} />
          </>
        )}
        {stage === "back" && `Back since ${formatDate(order.receivedOn)}`}
        {stage === "fitted" && formatDate(order.fittedOn)}
        {order.cancelledAt && `${formatDate(toZoned(order.cancelledAt, timeZone).date)}: ${order.cancelReason}`}
      </span>
    </>
  );
}
