import { can, type CurrentUser } from "@/server/auth";
import { getChart, getChartHistory, listToothTreatments } from "@/server/services/dental-chart";
import { listOpenPlanItems } from "@/server/services/treatment-plans";
import { listActiveTreatments } from "@/server/services/treatments";
import type { ClinicSettings } from "@/server/services/settings";
import { ageOn, today } from "@/lib/dates";
import type { ToothNotation } from "@/lib/teeth";
import { ChartPanel } from "./chart-panel";

export async function ChartTab({
  patientId,
  dateOfBirth,
  user,
  settings,
  active,
}: {
  patientId: string;
  dateOfBirth: string | null;
  user: CurrentUser;
  settings: ClinicSettings;
  active: boolean;
}) {
  const [chart, history, planned, treatments, catalogue] = await Promise.all([
    getChart(patientId),
    getChartHistory(patientId),
    listOpenPlanItems(patientId),
    listToothTreatments(patientId),
    listActiveTreatments(),
  ]);
  const age = dateOfBirth ? ageOn(dateOfBirth, today(settings.timezone)) : null;
  return (
    <ChartPanel
      patientId={patientId}
      chart={Object.fromEntries(chart.map((c) => [c.tooth, c]))}
      history={history}
      planned={planned}
      treatments={treatments}
      catalogue={catalogue}
      currency={settings.currency}
      notation={settings.toothNumbering as ToothNotation}
      defaultDentition={age !== null && age < 6 ? "primary" : "permanent"}
      canEdit={active && can(user, "clinical.write")}
      timeZone={settings.timezone}
    />
  );
}
