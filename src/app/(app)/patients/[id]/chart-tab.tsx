import { can, type CurrentUser } from "@/server/auth";
import { getChart, getChartHistory } from "@/server/services/dental-chart";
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
  const [chart, history] = await Promise.all([getChart(patientId), getChartHistory(patientId)]);
  const age = dateOfBirth ? ageOn(dateOfBirth, today(settings.timezone)) : null;
  return (
    <ChartPanel
      patientId={patientId}
      chart={Object.fromEntries(chart.map((c) => [c.tooth, c]))}
      history={history}
      notation={settings.toothNumbering as ToothNotation}
      defaultDentition={age !== null && age < 6 ? "primary" : "permanent"}
      canEdit={active && can(user, "clinical.write")}
      timeZone={settings.timezone}
    />
  );
}
