import Link from "@/components/link";
import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/dates";
import { isLate, labStage, labWorkName } from "@/lib/lab";
import type { ToothNotation } from "@/lib/teeth";
import type { PatientLabOrder } from "@/server/services/lab";

/** On an appointment: what has come back to be fitted, and what might not be here by then. */
export function LabNotices({ orders, visitDate, today, notation }: { orders: PatientLabOrder[]; visitDate: string; today: string; notation: ToothNotation }) {
  return orders
    .filter((order) => ["at_lab", "back"].includes(labStage(order)))
    .map((order) => {
      const back = !!order.receivedOn;
      const doubtful = isLate(order, today) || order.dueOn >= visitDate;
      const laboratory = order.laboratoryPhone ? `${order.laboratory} (${order.laboratoryPhone})` : order.laboratory;
      return (
        <Alert
          key={order.id}
          variant={back ? "success" : doubtful ? "warning" : "info"}
          title={`${back ? "Back from" : "Still at"} the laboratory: ${labWorkName(order, notation)}`}
          action={
            <Button variant="outline" size="sm" asChild>
              <Link href={`/lab/${order.id}`}>Lab order</Link>
            </Button>
          }
        >
          {back ? "Ready to be fitted at this appointment." : `Expected back ${formatDate(order.dueOn, "long")}.${doubtful ? ` Call ${laboratory} if this appointment depends on it.` : ""}`}
        </Alert>
      );
    });
}
