import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { db, pool } from "@/lib/db";
import { today } from "@/lib/dates";
import { actorFor, can, getCurrentUser, getSettings } from "@/server/auth";
import { backUp } from "@/server/backup";
import { downloadResponse } from "@/server/exports/download";
import { recordBackup } from "@/server/services/backups";

/** X-rays of several years take a while. */
export const maxDuration = 300;

/** A copy of everything the clinic has recorded; with ?files=all also of every uploaded file. */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Please sign in to make a backup.", { status: 401 });
  if (!can(user, "settings.manage")) return new Response("Your role does not include backups.", { status: 403 });
  const withFiles = request.nextUrl.searchParams.get("files") === "all";
  const actor = await actorFor(user);

  // Sent while it is written, because it can be large. It only counts as a backup once all of it is on its way.
  async function* copy() {
    yield* backUp(pool, { withFiles });
    await recordBackup(db, actor, withFiles ? "records and files" : "records");
  }
  const { timezone } = await getSettings();
  return downloadResponse(Readable.toWeb(Readable.from(copy())) as ReadableStream, "zip", `clinic-backup-${withFiles ? "with-files-" : ""}${today(timezone)}`);
}
