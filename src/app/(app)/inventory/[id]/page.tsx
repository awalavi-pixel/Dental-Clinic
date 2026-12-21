import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ArrowLeftRight } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { getItem, INVENTORY_PAGE_SIZE, listCategories, listMovements, listSupplierOptions } from "@/server/services/inventory";
import { NoAccess } from "@/components/no-access";
import { Alert } from "@/components/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { formatDate, today as todayIn } from "@/lib/dates";
import { expiryAlert, stockAlert } from "@/lib/inventory";
import { formatMoney, formatQuantity, money } from "@/lib/money";
import { flatParams, readPage } from "@/lib/search-params";
import { ItemActiveButton, ItemEditor, StockDialog } from "../inventory-actions";
import { MovementsTable } from "../movements-table";

export async function generateMetadata({ params }: PageProps<"/inventory/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return { title: "Inventory item" };
  const user = await requireUser();
  if (!can(user, "inventory.view")) return { title: "Inventory item" };
  const item = await getItem(id);
  return { title: item ? item.name : "Inventory item" };
}

export default async function InventoryItemPage({ params, searchParams }: PageProps<"/inventory/[id]">) {
  const user = await requireUser();
  if (!can(user, "inventory.view")) return <NoAccess what="inventory" />;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [item, settings, sp] = await Promise.all([getItem(id), getSettings(), searchParams]);
  if (!item) notFound();
  const page = readPage(sp);
  const canManage = can(user, "inventory.manage");
  const [{ rows, total }, suppliers, categories] = await Promise.all([
    listMovements({ itemId: id, page }, settings.timezone),
    canManage ? listSupplierOptions() : Promise.resolve([]),
    canManage ? listCategories() : Promise.resolve([]),
  ]);
  const today = todayIn(settings.timezone);
  const alert = stockAlert(item.currentStock, item.minStock);
  const expiry = expiryAlert(item.expiryDate, item.currentStock, today);
  const min = money(item.minStock);
  const currency = settings.currency;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {!item.isActive && (
        <Alert variant="warning" title="Inactive item">
          It is left out of the stock lists and alerts. Reactivate it to record stock again.
        </Alert>
      )}
      <section className="rounded-2xl border border-border bg-card shadow-card">
        <div className="flex flex-col gap-4 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[22px] font-semibold tracking-tight">{item.name}</h1>
              {alert === "out" && <Badge tone="red">Out of stock</Badge>}
              {alert === "low" && <Badge tone="amber">Low stock</Badge>}
              {expiry && <Badge tone={expiry === "expired" ? "red" : "amber"}>{expiry === "expired" ? "Expired" : "Expiring soon"}</Badge>}
              {!item.isActive && <Badge>Inactive</Badge>}
            </div>
            <p className="mt-1 text-[13px] text-muted-foreground">{[item.category, item.sku && `SKU ${item.sku}`, item.location].filter(Boolean).join(" · ")}</p>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              {item.isActive && (
                <>
                  <StockDialog item={item} direction="in" suppliers={suppliers} currency={currency} />
                  <StockDialog item={item} direction="out" suppliers={suppliers} currency={currency} />
                </>
              )}
              <ItemEditor item={item} suppliers={suppliers} categories={categories} currency={currency} />
              <ItemActiveButton id={item.id} name={item.name} active={item.isActive} />
            </div>
          )}
        </div>
        <dl className="grid grid-cols-2 border-t border-border sm:grid-cols-3 lg:grid-cols-5 [&>div]:border-border [&>div]:px-5 [&>div]:py-4">
          <Stat label="In stock" value={`${formatQuantity(item.currentStock)} ${item.unit}`} tone={alert ? (alert === "out" ? "red" : "amber") : undefined} />
          <Stat label="Minimum" value={min.greaterThan(0) ? `${formatQuantity(min)} ${item.unit}` : "No alert"} />
          <Stat label="Purchase price" value={item.purchasePrice ? formatMoney(item.purchasePrice, currency) : "Not recorded"} hint={item.purchasePrice ? `per ${item.unit}` : undefined} />
          <Stat label="Last purchase" value={item.lastPurchaseDate ? formatDate(item.lastPurchaseDate) : "None recorded"} />
          <Stat label="Expiry" value={item.expiryDate ? formatDate(item.expiryDate) : "Not set"} tone={expiry === "expired" ? "red" : expiry ? "amber" : undefined} />
        </dl>
        {(item.supplierName || item.notes) && (
          <div className="grid gap-4 border-t border-border px-5 py-4 text-[13px] sm:grid-cols-2 sm:px-6">
            {item.supplierName && (
              <p>
                <span className="text-muted-foreground">Supplier: </span>
                {item.supplierName}
                {item.supplierPhone && <span className="text-muted-foreground"> · {item.supplierPhone}</span>}
              </p>
            )}
            {item.notes && <p className="whitespace-pre-line">{item.notes}</p>}
          </div>
        )}
      </section>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Stock history</CardTitle>
        </CardHeader>
        {rows.length === 0 ? (
          <EmptyState icon={ArrowLeftRight} title="No movements yet" description="Purchases, use, write-offs and corrections of this item will be listed here." />
        ) : (
          <>
            <MovementsTable rows={rows} showItem={false} timeZone={settings.timezone} currency={currency} />
            <Pagination page={page} pageSize={INVENTORY_PAGE_SIZE} total={total} params={flatParams(sp)} basePath={`/inventory/${id}`} />
          </>
        )}
      </Card>
    </div>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "red" | "amber" }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={tone === "red" ? "mt-1 font-semibold text-danger" : tone === "amber" ? "mt-1 font-semibold text-amber-600 dark:text-amber-400" : "mt-1 font-semibold"}>{value}</dd>
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}
