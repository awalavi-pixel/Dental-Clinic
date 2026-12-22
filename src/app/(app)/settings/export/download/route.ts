import type { NextRequest } from "next/server";
import { actorFor, can, getCurrentUser, getSettings } from "@/server/auth";
import { exportCsv, exportWorkbook } from "@/server/exports/data-export";
import { dataset, exportableDatasets } from "@/server/exports/datasets";
import { downloadResponse } from "@/server/exports/download";
import { audit } from "@/server/services/audit";
import { UserError } from "@/lib/action-result";
import { db } from "@/lib/db";
import { today } from "@/lib/dates";
import { clinicWide } from "@/lib/permissions";
import { readEnum } from "@/lib/search-params";
import { pluralize } from "@/lib/utils";

/** Years of records take a while to write. */
export const maxDuration = 300;

/** Downloads the clinic's records: ?data=invoices&format=csv, or ?data=all&format=xlsx for one workbook with everything the person may see. */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Please sign in to export data.", { status: 401 });
  if (!can(user, "data.export")) return new Response("Your role does not include exporting data.", { status: 403 });
  const params = Object.fromEntries(request.nextUrl.searchParams);
  const permissions = clinicWide(user.permissions);
  const available = exportableDatasets(permissions);
  const data = readEnum(params, "data", ["all", ...available]);
  const format = readEnum(params, "format", ["xlsx", "csv"]);
  if (!data || !format || (data === "all" && format === "csv")) return new Response("Unknown export, or your role does not include these records.", { status: 400 });

  const settings = await getSettings();
  const reader = { permissions, timeZone: settings.timezone };
  const about = { settings, preparedBy: user.fullName, preparedAt: new Date() };
  try {
    // The file is complete before anything is sent, so a failure never leaves someone with half of it.
    const file = data !== "all" && format === "csv" ? await exportCsv(data, reader) : await exportWorkbook(data === "all" ? available : [data], reader, about);
    const what = data === "all" ? `all clinic data (${pluralize(available.length, "table")}` : `${dataset(data).title.toLowerCase()} (${format.toUpperCase()}`;
    await audit(db, await actorFor(user), { action: "data.export", entityType: "data_export", entityId: data, summary: `Exported ${what}, ${pluralize(file.rows, "row")})` });
    return downloadResponse(file.bytes, format, `clinic-${data.replaceAll("_", "-")}-${today(settings.timezone)}`);
  } catch (error) {
    if (error instanceof UserError) return new Response(error.message, { status: 422 });
    throw error;
  }
}
