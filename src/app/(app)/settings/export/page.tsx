import type { Metadata } from "next";
import Link from "@/components/link";
import { can, requireUser } from "@/server/auth";
import { dataset, DATASET_GROUPS, exportableDatasets } from "@/server/exports/datasets";
import { Alert } from "@/components/alert";
import { DownloadButton } from "@/components/download-button";
import { NoAccess } from "@/components/no-access";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { clinicWide } from "@/lib/permissions";
import { SettingsHeader } from "../settings-header";

export const metadata: Metadata = { title: "Export data" };

const href = (data: string, format: string) => `/settings/export/download?${new URLSearchParams({ data, format })}`;

export default async function ExportPage() {
  const user = await requireUser();
  if (!can(user, "data.export")) return <NoAccess what="the data export" />;
  const available = exportableDatasets(clinicWide(user.permissions));
  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader
        title="Export data"
        description="The clinic's records as files, to analyse, hand over or keep."
        actions={
          can(user, "audit.view") && (
            <Link href="/settings/audit?area=exports" className="text-[13px] font-medium text-brand hover:underline">
              Past exports
            </Link>
          )
        }
      />
      <div className="space-y-6">
        <Alert variant="warning" title="These files are confidential">
          They hold patient and financial records and are not protected once they leave the app. Keep them as safe as the clinic&apos;s own system. Every export is recorded in the audit log.
        </Alert>
        <Card>
          <CardHeader className="flex-col pb-5 sm:flex-row sm:items-center">
            <div>
              <CardTitle>Everything in one Excel workbook</CardTitle>
              <CardDescription>All {available.length} tables below, one per sheet. It is for reading and cannot restore the app: Settings → Backup makes a copy that can.</CardDescription>
            </div>
            <DownloadButton href={href("all", "xlsx")} variant="brand">
              Download workbook
            </DownloadButton>
          </CardHeader>
        </Card>
        {DATASET_GROUPS.map((group) => {
          const keys = available.filter((key) => dataset(key).group === group);
          if (keys.length === 0) return null;
          return (
            <Card key={group} className="overflow-hidden">
              <CardHeader className="pb-4">
                <CardTitle>{group}</CardTitle>
              </CardHeader>
              <ul className="divide-y divide-border border-t border-border">
                {keys.map((key) => (
                  <li key={key} className="flex flex-col gap-3 px-5 py-3.5 text-[13px] sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-medium">{dataset(key).title}</p>
                      <p className="text-muted-foreground">{dataset(key).description}</p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <DownloadButton href={href(key, "xlsx")} variant="outline" size="sm" aria-label={`${dataset(key).title} as Excel`}>
                        Excel
                      </DownloadButton>
                      <DownloadButton href={href(key, "csv")} variant="outline" size="sm" aria-label={`${dataset(key).title} as CSV`}>
                        CSV
                      </DownloadButton>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
