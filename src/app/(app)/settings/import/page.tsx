import type { Metadata } from "next";
import { can, getSettings, requireUser } from "@/server/auth";
import { DownloadButton } from "@/components/download-button";
import { NoAccess } from "@/components/no-access";
import { today } from "@/lib/dates";
import { SettingsHeader } from "../settings-header";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import patients" };

export default async function ImportPage() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) return <NoAccess what="the import of patients" />;
  const settings = await getSettings();
  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader
        title="Import patients"
        description="The patients the clinic already has, from an Excel or CSV list."
        actions={
          <DownloadButton href="/settings/import/template" variant="outline">
            Download template
          </DownloadButton>
        }
      />
      <ImportForm today={today(settings.timezone)} />
    </div>
  );
}
