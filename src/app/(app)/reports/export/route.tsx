import type { NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { actorFor, can, getCurrentUser, getSettings } from "@/server/auth";
import { csvDocument } from "@/server/exports/csv";
import { addTableSheet, workbookBytes } from "@/server/exports/xlsx";
import { ReportDocument } from "@/server/pdf/report-document";
import { pdfResponse } from "@/server/pdf/respond";
import { audit } from "@/server/services/audit";
import { buildExport, type ExportedReport } from "@/server/services/reports";
import type { ClinicSettings } from "@/server/services/settings";
import { db } from "@/lib/db";
import { today as todayIn } from "@/lib/dates";
import { canOpenReport, monthToDate, rangeProblem, readGranularity, readRange, REPORT_KEYS } from "@/lib/reports";
import { readEnum } from "@/lib/search-params";

const FORMATS = { xlsx: "Excel", csv: "CSV", pdf: "PDF" } as const;
type Format = keyof typeof FORMATS;

function download(body: BodyInit, type: string, filename: string): Response {
  return new Response(body, {
    headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" },
  });
}

async function render(report: ExportedReport, format: Format, settings: ClinicSettings, preparedBy: string): Promise<Response> {
  const heading = [settings.name, `${report.title}, ${report.period}`, `Amounts in ${settings.currency}`];
  switch (format) {
    case "csv":
      return download(csvDocument(heading, report.tables), "text/csv; charset=utf-8", `${report.slug}.csv`);
    case "xlsx": {
      const workbook = new ExcelJS.Workbook();
      workbook.creator = settings.name;
      report.tables.forEach((table, i) => addTableSheet(workbook, table, i === 0 ? heading : []));
      return download(await workbookBytes(workbook), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `${report.slug}.xlsx`);
    }
    case "pdf":
      return pdfResponse(<ReportDocument report={report} settings={settings} preparedBy={preparedBy} preparedAt={new Date()} />, `${report.slug}.pdf`);
  }
}

/** Downloads a report with the figures its screen shows: /reports/export?report=financial&format=xlsx&from=…&to=…&by=month */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Please sign in to download reports.", { status: 401 });
  const params = Object.fromEntries(request.nextUrl.searchParams);
  const report = readEnum(params, "report", REPORT_KEYS);
  const format = readEnum(params, "format", Object.keys(FORMATS) as Format[]);
  if (!report || !format) return new Response("Unknown report or format.", { status: 400 });
  if (!canOpenReport(user, report)) return new Response("Your role does not include this report.", { status: 403 });

  const settings = await getSettings();
  const range = readRange(params, monthToDate(todayIn(settings.timezone)));
  const problem = rangeProblem(range);
  if (problem) return new Response(problem, { status: 400 });

  const built = await buildExport(report, range, settings, { granularity: readGranularity(params, range), withMoney: can(user, "reports.financial") });
  const response = await render(built, format, settings, user.fullName);
  await audit(db, await actorFor(user), {
    action: "report.export",
    entityType: "report",
    entityId: report,
    summary: `Exported the ${built.title.toLowerCase()} for ${built.period} (${FORMATS[format]})`,
  });
  return response;
}
