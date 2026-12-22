import { timingSafeEqual } from "node:crypto";
import { loadSettings, recordSchedulerRun } from "@/server/services/settings";
import { processDueReminders } from "@/server/services/reminders";
import { collectAlerts } from "@/server/services/alerts";
import { today } from "@/lib/dates";

export const dynamic = "force-dynamic";

function authorized(request: Request, secret: string): boolean {
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Sends due appointment reminders and refreshes staff alerts. Call it every 5–10 minutes from a
 * scheduler with `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends this header itself).
 */
async function handle(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return Response.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  if (!authorized(request, secret)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const settings = await loadSettings();
  const reminders = await processDueReminders(settings);
  await collectAlerts(settings, today(settings.timezone));
  await recordSchedulerRun();
  return Response.json({ ok: true, reminders });
}

export const GET = handle;
export const POST = handle;
