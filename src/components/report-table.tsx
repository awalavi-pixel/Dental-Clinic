"use client";
import Link from "next/link";
import { useState } from "react";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { formatCell, formatRow, isNumericColumn, type ReportTable } from "@/lib/reports";
import { cn } from "@/lib/utils";

type TableProps = {
  table: ReportTable;
  currency: string;
  /** Draws a column's values as thin bars under the first cell, for comparing the rows at a glance. */
  bars?: number;
  /** How many rows to show; all of them unless set. */
  limit?: number;
};

export function ReportTableView({ table, currency, bars, limit }: TableProps) {
  const rows = limit === undefined ? table.rows : table.rows.slice(0, limit);
  const max = bars === undefined ? 0 : Math.max(0, ...table.rows.map((r) => Number(r.cells[bars])));
  const align = (i: number) => (isNumericColumn(table, i) ? "text-right tabular-nums" : undefined);
  return (
    <Table>
      <THead>
        <tr>
          {table.columns.map((c, i) => (
            <TH key={i} className={cn("border-t border-border", align(i))}>
              {c.kind === "money" ? `${c.label} (${currency})` : c.label}
            </TH>
          ))}
        </tr>
      </THead>
      <TBody>
        {rows.map((row, r) => {
          const [first, ...others] = formatRow(table, row, currency);
          return (
            <TR key={r}>
              <TD className="min-w-40">
                {row.href ? (
                  <Link href={row.href} className="font-medium hover:text-brand">
                    {first}
                  </Link>
                ) : (
                  <span className="font-medium">{first}</span>
                )}
                {bars !== undefined && max > 0 && <span aria-hidden className="mt-1.5 block h-1 rounded-r-full bg-series-1" style={{ width: `${(Number(row.cells[bars]) / max) * 100}%` }} />}
              </TD>
              {others.map((text, i) => (
                <TD key={i} className={cn("whitespace-nowrap", align(i + 1), row.cells[i + 1] === null && "text-muted-foreground")}>
                  {text}
                </TD>
              ))}
            </TR>
          );
        })}
      </TBody>
      {table.total && (
        <tfoot>
          <tr className="bg-subtle font-semibold">
            {table.total.map((cell, i) => (
              <td key={i} className={cn("whitespace-nowrap border-t border-border px-4 py-3 first:pl-5 last:pr-5", align(i))}>
                {cell === null ? "" : formatCell(cell, table.columns[i].kind)}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </Table>
  );
}

const SHOWN = 10;

/** One table of a report in a card. Long tables show their first rows until expanded. */
export function ReportTableCard({ table, currency, bars, emptyText }: Omit<TableProps, "limit"> & { emptyText: string }) {
  const [expanded, setExpanded] = useState(false);
  // Hiding only one or two rows would not be worth a click.
  const long = table.rows.length > SHOWN + 2;
  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-4">
        <div>
          <CardTitle>{table.title}</CardTitle>
          {table.note && <CardDescription>{table.note}</CardDescription>}
        </div>
      </CardHeader>
      {table.rows.length === 0 ? (
        <p className="border-t border-border px-5 py-8 text-center text-[13px] text-muted-foreground">{emptyText}</p>
      ) : (
        <ReportTableView table={table} currency={currency} bars={bars} limit={long && !expanded ? SHOWN : undefined} />
      )}
      {long && (
        <CardFooter>
          <button type="button" onClick={() => setExpanded(!expanded)} className="cursor-pointer text-[13px] font-medium text-brand hover:underline">
            {expanded ? "Show fewer" : `Show all ${table.rows.length}`}
          </button>
        </CardFooter>
      )}
    </Card>
  );
}
