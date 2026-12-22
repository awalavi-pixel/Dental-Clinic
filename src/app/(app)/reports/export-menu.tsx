"use client";
import { Download, FileSpreadsheet, FileText, Sheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { DateRange } from "@/lib/dates";
import type { Granularity, ReportKey } from "@/lib/reports";

/** Downloads the report on screen, for the same dates and period length. */
export function ExportMenu({ report, range, granularity }: { report: ReportKey; range: DateRange; granularity: Granularity }) {
  const href = (format: string) => `/reports/export?${new URLSearchParams({ report, format, from: range.from, to: range.to, by: granularity })}`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          <Download /> Export
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem asChild>
          <a href={href("xlsx")} download>
            <FileSpreadsheet /> Excel workbook
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={href("csv")} download>
            <Sheet /> CSV
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={href("pdf")} target="_blank" rel="noreferrer">
            <FileText /> PDF to print
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
