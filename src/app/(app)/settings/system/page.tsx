import type { Metadata } from "next";
import { can, getSettings, requireUser } from "@/server/auth";
import { messagingStatus } from "@/server/messaging";
import { storageProblem, storageStatus } from "@/server/storage";
import { NoAccess } from "@/components/no-access";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRelative } from "@/lib/dates";
import type { Tone } from "@/lib/labels";
import { SettingsHeader } from "../settings-header";
import { SessionsForm } from "./sessions-form";

export const metadata: Metadata = { title: "Security & system" };

type Service = { name: string; detail: string; status: string; tone: Tone };

const SCHEDULER_PAUSE_MINUTES = 30;

/** A service that only needs its keys: ready, not set up, or set up wrongly. */
function keyed(name: string, purpose: string, ready: boolean, error: string | null): Service {
  if (error) return { name, detail: error, status: "Problem", tone: "red" };
  return { name, detail: purpose, status: ready ? "Set up" : "Not set up", tone: ready ? "green" : "neutral" };
}

function scheduler(lastRun: Date | null, now: Date, timeZone: string): Service {
  const name = "Scheduled jobs";
  const purpose = "Calls the app every few minutes to send reminders and collect the day's alerts.";
  if (!process.env.CRON_SECRET) return { name, detail: purpose, status: "Not set up", tone: "neutral" };
  if (!lastRun) return { name, detail: `${purpose} It has not called yet.`, status: "Waiting", tone: "amber" };
  const running = now.getTime() - lastRun.getTime() < SCHEDULER_PAUSE_MINUTES * 60_000;
  return { name, detail: `${purpose} Last call: ${formatRelative(lastRun, timeZone)}.`, status: running ? "Working" : "Stopped", tone: running ? "green" : "amber" };
}

export default async function SystemSettingsPage() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) return <NoAccess what="the clinic's settings" />;
  const settings = await getSettings();
  const storage = storageStatus();
  const messaging = messagingStatus();
  const services: Service[] = [
    keyed("File storage", "X-rays, photos, reports and receipts that staff upload.", storage.ready, storage.ready ? await storageProblem() : storage.error),
    keyed("WhatsApp", "Automatic appointment reminders by WhatsApp.", messaging.whatsapp, messaging.error),
    keyed("SMS", "Automatic appointment reminders by SMS.", messaging.sms, messaging.error),
    scheduler(settings.schedulerRanAt, new Date(), settings.timezone),
  ];
  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader title="Security & system" description="Automatic sign-out, and the services this installation is connected to." />
      <div className="space-y-6">
        <SessionsForm defaults={{ sessionIdleMinutes: settings.sessionIdleMinutes, sessionMaxHours: settings.sessionMaxHours }} />
        <Card className="overflow-hidden">
          <CardHeader className="pb-4">
            <div>
              <CardTitle>Connected services</CardTitle>
              <CardDescription>Set up on the server by whoever installed the app, because they need secret keys. The README explains each one.</CardDescription>
            </div>
          </CardHeader>
          <ul className="divide-y divide-border border-t border-border">
            {services.map((s) => (
              <li key={s.name} className="flex items-start justify-between gap-4 px-5 py-3.5 text-[13px]">
                <div className="min-w-0">
                  <p className="font-medium">{s.name}</p>
                  <p className={s.tone === "red" ? "text-danger" : "text-muted-foreground"}>{s.detail}</p>
                </div>
                <Badge tone={s.tone}>{s.status}</Badge>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader className="pb-5">
            <div>
              <CardTitle>Backups</CardTitle>
              <CardDescription>
                The clinic&apos;s records are in the database and its uploaded files in the file storage. Both need regular copies kept somewhere else: the README (Backups) has the commands, and how to
                put a copy back. The data export is for reading and sharing records; it cannot restore the app.
              </CardDescription>
            </div>
          </CardHeader>
        </Card>
      </div>
    </div>
  );
}
