import type { Metadata } from "next";
import { Download } from "lucide-react";
import { Alert } from "@/components/alert";
import { DownloadButton } from "@/components/download-button";
import { NoAccess } from "@/components/no-access";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { pool } from "@/lib/db";
import { formatDateTime } from "@/lib/dates";
import { pluralize } from "@/lib/utils";
import { can, getSettings, requireUser } from "@/server/auth";
import { storedFiles } from "@/server/backup";
import { lastBackup } from "@/server/services/backups";
import { SettingsHeader } from "../settings-header";

export const metadata: Metadata = { title: "Backup" };

export default async function BackupPage() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) return <NoAccess what="backups" />;
  const [settings, last, files] = await Promise.all([getSettings(), lastBackup(), storedFiles(pool)]);
  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader title="Backup" description={last ? `Last made on ${formatDateTime(last.at, settings.timezone)} by ${last.by}.` : "There is none yet."} />
      <div className="space-y-6">
        <Alert variant="warning" title="Keep the file where only you can open it">
          It holds the records of every patient and has no password. Should the clinic&apos;s data ever be lost, whoever set up the app can bring all of it back from this file.
        </Alert>
        <Card>
          <CardHeader className="flex-col pb-5 sm:flex-row sm:items-center">
            <div>
              <CardTitle>All records</CardTitle>
              <CardDescription>Patients, appointments, treatments, invoices, payments and everything else. Best at the end of every working day.</CardDescription>
            </div>
            <DownloadButton href="/settings/backup/download" variant="brand">
              Download records
            </DownloadButton>
          </CardHeader>
        </Card>
        {files.length > 0 && (
          <Card>
            <CardHeader className="flex-col pb-5 sm:flex-row sm:items-center">
              <div>
                <CardTitle>All records and files</CardTitle>
                <CardDescription>
                  The same with the {pluralize(files.length, "uploaded file")}: X-rays, photos, reports and receipts. A file never changes once it is uploaded, so once a month is enough.
                </CardDescription>
              </div>
              <Button asChild variant="outline">
                <a href="/settings/backup/download?files=all" download>
                  <Download /> Download everything
                </a>
              </Button>
            </CardHeader>
          </Card>
        )}
      </div>
    </div>
  );
}
