import Link from "@/components/link";
import type { Metadata } from "next";
import { ArrowLeftRight, Truck } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { INVENTORY_PAGE_SIZE, inventorySummary, listCategories, listMovements, listSupplierOptions, listSuppliers } from "@/server/services/inventory";
import type { ClinicSettings } from "@/server/services/settings";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { LinkTabs } from "@/components/link-tabs";
import { StatCard } from "@/components/stat-card";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { ClearFilters, DateParam, SearchParamInput, SelectParam } from "@/components/url-filters";
import { today as todayIn } from "@/lib/dates";
import { EXPIRY_WARNING_DAYS, MOVEMENT_TYPES } from "@/lib/inventory";
import { movementTypeLabels } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { flatParams, readDate, readEnum, readPage, readParam, type SearchParams } from "@/lib/search-params";
import { pluralize } from "@/lib/utils";
import { ItemEditor, SupplierActiveButton, SupplierEditor } from "./inventory-actions";
import { ItemsView } from "./items-view";
import { MovementsTable } from "./movements-table";

export const metadata: Metadata = { title: "Inventory" };

const TABS = ["items", "movements", "suppliers"] as const;

export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  const user = await requireUser();
  if (!can(user, "inventory.view")) return <NoAccess what="inventory" />;
  const [settings, sp] = await Promise.all([getSettings(), searchParams]);
  const today = todayIn(settings.timezone);
  const tab = readEnum(sp, "tab", TABS) ?? "items";
  const canManage = can(user, "inventory.manage");
  const [summary, suppliers, categories] = await Promise.all([inventorySummary(today), listSupplierOptions(), listCategories()]);
  const newItem = canManage ? <ItemEditor suppliers={suppliers} categories={categories} currency={settings.currency} /> : null;

  return (
    <>
      <PageHeader title="Inventory" description="Dental supplies in stock, what came in and went out, and who supplies them." actions={newItem} />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Items in stock"
          value={String(summary.items)}
          hint={`${formatMoney(summary.stockValue, settings.currency)} at purchase price${summary.unpriced ? ` (${summary.unpriced} without a price)` : ""}`}
        />
        <StatCard label="Need reordering" value={String(summary.reorder)} tone={summary.reorder ? "amber" : undefined} hint={summary.outOfStock ? `${summary.outOfStock} out of stock` : "At or below their minimum"} />
        <StatCard label={`Expiring in ${EXPIRY_WARNING_DAYS} days`} value={String(summary.expiring)} tone={summary.expiring ? "amber" : undefined} hint="Use these first" />
        <StatCard label="Expired" value={String(summary.expired)} tone={summary.expired ? "red" : undefined} hint="Still recorded as in stock" />
      </div>
      <LinkTabs
        className="mb-6"
        active={tab}
        tabs={[
          { key: "items", label: "Items", href: "/inventory" },
          { key: "movements", label: "Stock movements", href: "/inventory?tab=movements" },
          { key: "suppliers", label: "Suppliers", href: "/inventory?tab=suppliers" },
        ]}
      />
      {tab === "items" && <ItemsView sp={sp} settings={settings} today={today} categories={categories} suppliers={suppliers} canManage={canManage} newItem={newItem} />}
      {tab === "movements" && <MovementsView sp={sp} settings={settings} />}
      {tab === "suppliers" && <SuppliersView canManage={canManage} />}
    </>
  );
}

async function MovementsView({ sp, settings }: { sp: SearchParams; settings: ClinicSettings }) {
  const page = readPage(sp);
  const { rows, total } = await listMovements(
    { q: readParam(sp, "q")?.slice(0, 100), type: readEnum(sp, "type", MOVEMENT_TYPES), from: readDate(sp, "from"), to: readDate(sp, "to"), page },
    settings.timezone,
  );
  const filtered = ["q", "type", "from", "to"].some((k) => readParam(sp, k));
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-2 border-b border-border p-4 2xl:flex-row 2xl:items-center">
        <SearchParamInput placeholder="Item name" className="2xl:max-w-xs" />
        <div className="flex flex-wrap items-center gap-2">
          <SelectParam name="type" placeholder="All movements" options={MOVEMENT_TYPES.map((t) => ({ value: t, label: movementTypeLabels[t] }))} />
          <DateParam name="from" label="From" />
          <DateParam name="to" label="to" />
          <ClearFilters keys={["q", "type", "from", "to"]} />
        </div>
      </div>
      {rows.length === 0 ? (
        <EmptyState
          icon={ArrowLeftRight}
          title={filtered ? "No movements match" : "No stock movements yet"}
          description={filtered ? "Try another search or clear the filters." : "Purchases, use, write-offs and corrections are listed here as they are recorded."}
        />
      ) : (
        <>
          <MovementsTable rows={rows} showItem timeZone={settings.timezone} currency={settings.currency} />
          <Pagination page={page} pageSize={INVENTORY_PAGE_SIZE} total={total} params={flatParams(sp)} basePath="/inventory" />
        </>
      )}
    </Card>
  );
}

async function SuppliersView({ canManage }: { canManage: boolean }) {
  const suppliers = await listSuppliers();
  const create = canManage ? <SupplierEditor /> : null;
  if (suppliers.length === 0) {
    return (
      <Card>
        <EmptyState icon={Truck} title="No suppliers yet" description="Keep the contact details of the companies the clinic buys supplies from." action={create} />
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      {create && <div className="flex justify-end">{create}</div>}
      <Card className="overflow-hidden">
        <Table>
          <THead>
            <tr>
              <TH>Supplier</TH>
              <TH>Contact</TH>
              <TH>Address</TH>
              <TH className="text-right">Items</TH>
              {canManage && <TH />}
            </tr>
          </THead>
          <TBody>
            {suppliers.map((s) => (
              <TR key={s.id}>
                <TD className="whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{s.name}</span>
                    {!s.isActive && <Badge>Inactive</Badge>}
                  </div>
                  {s.contactPerson && <span className="block text-xs text-muted-foreground">{s.contactPerson}</span>}
                </TD>
                <TD className="whitespace-nowrap text-muted-foreground">
                  {s.phone ?? "—"}
                  {s.email && <span className="block text-xs">{s.email}</span>}
                </TD>
                <TD className="min-w-48 max-w-sm text-muted-foreground">{s.address ?? "—"}</TD>
                <TD className="whitespace-nowrap text-right tabular-nums">
                  {s.itemCount > 0 ? (
                    <Link href={`/inventory?supplier=${s.id}`} className="hover:text-brand">
                      {pluralize(s.itemCount, "item")}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">None</span>
                  )}
                </TD>
                {canManage && (
                  <TD className="w-px whitespace-nowrap text-right">
                    <SupplierEditor supplier={s} />
                    <SupplierActiveButton id={s.id} name={s.name} active={s.isActive} />
                  </TD>
                )}
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
