import Link from "@/components/link";
import { FlaskConical, Plus } from "lucide-react";
import type { PatientLabOrder } from "@/server/services/lab";
import type { ClinicSettings } from "@/server/services/settings";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { today } from "@/lib/dates";
import { labWorkName } from "@/lib/lab";
import type { ToothNotation } from "@/lib/teeth";
import { LabStatus } from "../../lab/lab-status";

/** The patient's crowns, dentures and the like: where each one is, for whoever answers when the patient calls. */
export function LabCard({ patientId, orders, settings, active }: { patientId: string; orders: PatientLabOrder[]; settings: ClinicSettings; active: boolean }) {
  const now = today(settings.timezone);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FlaskConical className="size-4 text-brand" /> Lab work
        </CardTitle>
        {active && (
          <Button variant="ghost" size="xs" asChild>
            <Link href={`/lab/new?patient=${patientId}`}>
              <Plus /> New lab order
            </Link>
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border">
          {orders.map((order) => (
            <li key={order.id} className="flex flex-col justify-between gap-x-4 gap-y-1 py-2.5 text-[13px] first:pt-0 last:pb-0 sm:flex-row">
              <div className="min-w-0">
                <Link href={`/lab/${order.id}`} className="font-medium hover:text-brand">
                  {labWorkName(order, settings.toothNumbering as ToothNotation)}
                </Link>
                <span className="block text-xs text-muted-foreground">{order.laboratory}</span>
              </div>
              <div className="sm:max-w-[55%] sm:shrink-0 sm:text-right">
                <LabStatus order={order} today={now} timeZone={settings.timezone} />
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
