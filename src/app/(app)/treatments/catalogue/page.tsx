import type { Metadata } from "next";
import { can, getSettings, requireUser } from "@/server/auth";
import { listDentists } from "@/server/services/patients";
import { listCatalogue } from "@/server/services/treatments";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { formatDate, formatDuration } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { toothConditionMeta, treatmentCategoryLabels } from "@/lib/labels";
import { TreatmentTabs } from "../treatment-tabs";
import { DeleteTreatmentButton, TreatmentEditor } from "./treatment-editor";

export const metadata: Metadata = { title: "Treatment catalogue" };

export default async function CataloguePage() {
  const user = await requireUser();
  if (!can(user, "medical.view") && !can(user, "billing.view") && !can(user, "settings.manage")) return <NoAccess what="the treatment catalogue" />;
  const [settings, catalogue, dentists] = await Promise.all([getSettings(), listCatalogue(), listDentists()]);
  const canManage = can(user, "settings.manage");
  const unpriced = catalogue.filter((t) => t.isActive && t.standardPrice === null).length;

  return (
    <>
      <PageHeader
        title="Treatments"
        description="The services the clinic offers, with standard prices used when recording treatment and invoicing."
        actions={canManage && <TreatmentEditor currency={settings.currency} dentists={dentists} />}
      />
      <TreatmentTabs active="catalogue" permissions={user.permissions} />
      {unpriced > 0 && (
        <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100">
          {unpriced} active {unpriced === 1 ? "treatment has" : "treatments have"} no standard price yet; the price is entered each time{canManage ? " until you set one" : ""}.
        </p>
      )}
      <Card className="overflow-hidden">
        <Table>
          <THead>
            <tr>
              <TH>Treatment</TH>
              <TH>Category</TH>
              <TH className="text-right">Standard price</TH>
              <TH>Duration</TH>
              <TH>Dentist</TH>
              <TH>Dental chart</TH>
              <TH className="text-right">Performed</TH>
              {canManage && <TH />}
            </tr>
          </THead>
          <TBody>
            {catalogue.map((t) => (
              <TR key={t.id} className={t.isActive ? undefined : "opacity-60"}>
                <TD>
                  <span className="font-medium">{t.name}</span>
                  {!t.isActive && <Badge className="ml-2">Retired</Badge>}
                  {t.requiresTooth && <span className="block text-xs text-muted-foreground">Tooth required</span>}
                </TD>
                <TD className="whitespace-nowrap text-muted-foreground">{treatmentCategoryLabels[t.category]}</TD>
                <TD className="whitespace-nowrap text-right tabular-nums">
                  {t.standardPrice === null ? <span className="text-muted-foreground">Not set</span> : formatMoney(t.standardPrice, settings.currency)}
                </TD>
                <TD className="whitespace-nowrap text-muted-foreground">{t.durationMinutes ? formatDuration(t.durationMinutes) : "—"}</TD>
                <TD className="whitespace-nowrap text-muted-foreground">{t.dentistName ?? "Any"}</TD>
                <TD className="whitespace-nowrap text-muted-foreground">
                  {t.chartCondition ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full" style={{ background: toothConditionMeta[t.chartCondition].color }} />
                      Marks {toothConditionMeta[t.chartCondition].label.toLowerCase()}
                    </span>
                  ) : (
                    "—"
                  )}
                </TD>
                <TD className="whitespace-nowrap text-right text-muted-foreground">
                  {t.timesPerformed > 0 ? (
                    <>
                      <span className="font-medium text-foreground tabular-nums">{t.timesPerformed}×</span>
                      {t.lastPerformed && <span className="block text-xs">last {formatDate(t.lastPerformed)}</span>}
                    </>
                  ) : (
                    "Never"
                  )}
                </TD>
                {canManage && (
                  <TD className="w-px whitespace-nowrap text-right">
                    <TreatmentEditor treatment={t} currency={settings.currency} dentists={dentists} />
                    {t.timesPerformed === 0 && <DeleteTreatmentButton id={t.id} name={t.name} />}
                  </TD>
                )}
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </>
  );
}
