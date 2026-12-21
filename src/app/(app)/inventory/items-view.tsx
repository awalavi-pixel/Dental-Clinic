import Link from "next/link";
import { Package } from "lucide-react";
import { INVENTORY_PAGE_SIZE, ITEM_VIEWS, listItems, type InventoryRow } from "@/server/services/inventory";
import type { ClinicSettings } from "@/server/services/settings";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { ClearFilters, SearchParamInput, SelectParam } from "@/components/url-filters";
import { formatDate } from "@/lib/dates";
import { expiryAlert, stockAlert } from "@/lib/inventory";
import { formatMoney, formatQuantity, money } from "@/lib/money";
import { flatParams, readEnum, readPage, readParam, readUuid, type SearchParams } from "@/lib/search-params";
import { StockDialog, type SupplierOption } from "./inventory-actions";

const VIEW_LABELS = { reorder: "Needs reordering", expiry: "Expiring or expired", inactive: "Inactive items" } as const;
const FILTER_KEYS = ["q", "view", "category", "supplier"];

export async function ItemsView({
  sp,
  settings,
  today,
  categories,
  suppliers,
  canManage,
  newItem,
}: {
  sp: SearchParams;
  settings: ClinicSettings;
  today: string;
  categories: string[];
  suppliers: SupplierOption[];
  canManage: boolean;
  newItem: React.ReactNode;
}) {
  const page = readPage(sp);
  const view = readEnum(sp, "view", ITEM_VIEWS);
  const category = readParam(sp, "category")?.slice(0, 80);
  const { rows, total } = await listItems({ q: readParam(sp, "q")?.slice(0, 100), category, view, supplierId: readUuid(sp, "supplier"), page }, today);
  const filtered = FILTER_KEYS.some((k) => readParam(sp, k));

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-2 border-b border-border p-4 2xl:flex-row 2xl:items-center">
        <SearchParamInput placeholder="Item, SKU or category" className="2xl:max-w-xs" />
        <div className="flex flex-wrap items-center gap-2">
          <SelectParam name="view" placeholder="All active items" options={ITEM_VIEWS.map((v) => ({ value: v, label: VIEW_LABELS[v] }))} />
          <SelectParam name="category" placeholder="All categories" options={categories.map((c) => ({ value: c, label: c }))} />
          <SelectParam name="supplier" placeholder="All suppliers" options={suppliers.map((s) => ({ value: s.id, label: s.name }))} />
          <ClearFilters keys={FILTER_KEYS} />
        </div>
      </div>
      {rows.length === 0 ? (
        filtered ? (
          <EmptyState icon={Package} title="No items match" description="Try another search or clear the filters." />
        ) : (
          <EmptyState icon={Package} title="No inventory items yet" description="Add the supplies the clinic keeps in stock to track what comes in, what is used and what runs low." action={newItem} />
        )
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <TH>Item</TH>
                <TH>Category</TH>
                <TH className="text-right">In stock</TH>
                <TH>Expiry</TH>
                <TH>Last purchase</TH>
                <TH>Supplier</TH>
                {canManage && view !== "inactive" && <TH />}
              </tr>
            </THead>
            <TBody>
              {rows.map((item) => (
                <ItemRow key={item.id} item={item} today={today} currency={settings.currency} suppliers={suppliers} canManage={canManage && item.isActive} />
              ))}
            </TBody>
          </Table>
          <Pagination page={page} pageSize={INVENTORY_PAGE_SIZE} total={total} params={flatParams(sp)} basePath="/inventory" />
        </>
      )}
    </Card>
  );
}

function ItemRow({ item, today, currency, suppliers, canManage }: { item: InventoryRow; today: string; currency: string; suppliers: SupplierOption[]; canManage: boolean }) {
  const alert = stockAlert(item.currentStock, item.minStock);
  const expiry = expiryAlert(item.expiryDate, item.currentStock, today);
  const min = money(item.minStock);
  return (
    <TR>
      <TD className="min-w-48">
        <Link href={`/inventory/${item.id}`} className="font-medium hover:text-brand">
          {item.name}
        </Link>
        {(item.sku || item.location) && <span className="block text-xs text-muted-foreground">{[item.sku, item.location].filter(Boolean).join(" · ")}</span>}
      </TD>
      <TD className="whitespace-nowrap text-muted-foreground">{item.category}</TD>
      <TD className="whitespace-nowrap text-right">
        <span className="font-medium tabular-nums">
          {formatQuantity(item.currentStock)} {item.unit}
        </span>
        <span className="flex items-center justify-end gap-1.5 text-xs text-muted-foreground">
          {alert === "out" && <Badge tone="red">Out of stock</Badge>}
          {alert === "low" && <Badge tone="amber">Low</Badge>}
          {min.greaterThan(0) && `min ${formatQuantity(min)}`}
        </span>
      </TD>
      <TD className="whitespace-nowrap">
        {item.expiryDate ? formatDate(item.expiryDate) : <span className="text-muted-foreground">—</span>}
        {expiry && (
          <span className="block">
            <Badge tone={expiry === "expired" ? "red" : "amber"}>{expiry === "expired" ? "Expired" : "Expiring soon"}</Badge>
          </span>
        )}
      </TD>
      <TD className="whitespace-nowrap text-muted-foreground">
        {item.lastPurchaseDate ? formatDate(item.lastPurchaseDate) : "—"}
        {item.purchasePrice && (
          <span className="block text-xs">
            {formatMoney(item.purchasePrice, currency)} per {item.unit}
          </span>
        )}
      </TD>
      <TD className="whitespace-nowrap text-muted-foreground">{item.supplierName ?? "—"}</TD>
      {canManage && (
        <TD className="w-px whitespace-nowrap text-right">
          <StockDialog item={item} direction="in" suppliers={suppliers} currency={currency} compact />
          <StockDialog item={item} direction="out" suppliers={suppliers} currency={currency} compact />
        </TD>
      )}
    </TR>
  );
}
