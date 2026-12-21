import { Fragment } from "react";
import Link from "next/link";
import type { MovementRow } from "@/server/services/inventory";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { formatDate, formatDateTime } from "@/lib/dates";
import { movementTypeLabels } from "@/lib/labels";
import { formatMoney, formatQuantity, money } from "@/lib/money";
import { cn } from "@/lib/utils";

/** Stock movements, newest first; `showItem` adds the item column for the clinic-wide list. */
export function MovementsTable({ rows, showItem, timeZone, currency }: { rows: MovementRow[]; showItem: boolean; timeZone: string; currency: string }) {
  return (
    <Table>
      <THead>
        <tr>
          <TH>When</TH>
          {showItem && <TH>Item</TH>}
          <TH>Movement</TH>
          <TH className="text-right">Change</TH>
          <TH className="text-right">Stock after</TH>
          <TH>Details</TH>
        </tr>
      </THead>
      <TBody>
        {rows.map((m) => {
          const change = money(m.quantity);
          const details = [
            m.supplierName,
            m.reference && `Ref ${m.reference}`,
            m.unitCost && `${formatMoney(m.unitCost, currency)} per ${m.unit}`,
            m.expiryDate && `Expires ${formatDate(m.expiryDate)}`,
          ].filter(Boolean);
          return (
            <TR key={m.id}>
              <TD className="whitespace-nowrap">
                {formatDateTime(m.at, timeZone)}
                <span className="block text-xs text-muted-foreground">{m.byName ?? "System"}</span>
              </TD>
              {showItem && (
                <TD className="whitespace-nowrap">
                  <Link href={`/inventory/${m.itemId}`} className="font-medium hover:text-brand">
                    {m.itemName}
                  </Link>
                </TD>
              )}
              <TD className="whitespace-nowrap">{movementTypeLabels[m.type]}</TD>
              <TD className={cn("whitespace-nowrap text-right font-medium tabular-nums", change.isNegative() ? "text-danger" : "text-success")}>
                {change.isNegative() ? "−" : "+"}
                {formatQuantity(change.abs())} {m.unit}
              </TD>
              <TD className="whitespace-nowrap text-right tabular-nums">
                {formatQuantity(m.balanceAfter)} {m.unit}
              </TD>
              <TD className="min-w-48 max-w-md text-muted-foreground">
                {details.length > 0 && (
                  <span className="block">
                    {details.map((detail, i) => (
                      <Fragment key={i}>
                        {i > 0 && " · "}
                        <span className="whitespace-nowrap">{detail}</span>
                      </Fragment>
                    ))}
                  </span>
                )}
                {m.notes && <span className="block">{m.notes}</span>}
                {details.length === 0 && !m.notes && "—"}
              </TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}
