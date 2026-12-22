"use client";
import { useState } from "react";
import { Minus, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, Form, SubmitButton, useAction, useActionForm } from "@/components/form";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { createItemAction, recordMovementAction, saveSupplierAction, setItemActiveAction, setSupplierActiveAction, updateItemAction } from "@/server/actions/inventory";
import type { InventoryItem, SupplierRow } from "@/server/services/inventory";
import { isCorrection, STOCK_IN_TYPES, STOCK_OUT_TYPES, SUGGESTED_CATEGORIES, SUGGESTED_UNITS, type MovementType } from "@/lib/inventory";
import { movementTypeLabels } from "@/lib/labels";
import { formatQuantity, money } from "@/lib/money";

export type SupplierOption = { id: string; name: string };

type EditableItem = Pick<InventoryItem, "id" | "name" | "category" | "sku" | "unit" | "minStock" | "purchasePrice" | "supplierId" | "supplierName" | "expiryDate" | "location" | "notes">;

/** Adds an item (then opens its page) or edits one. Stock is changed with the stock dialogs, not here. */
type ItemProps = { item?: EditableItem; suppliers: SupplierOption[]; categories: string[]; currency: string };

export function ItemEditor(props: ItemProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {props.item ? (
          <Button variant="outline" size="sm">
            <Pencil /> Edit
          </Button>
        ) : (
          <Button variant="brand">
            <Plus /> New item
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="lg">
        <ItemForm {...props} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

// Dialog forms live inside DialogContent, which unmounts on close: each opening starts from the saved values, without old errors.
function ItemForm({ item, suppliers, categories, currency, onDone }: ItemProps & { onDone: () => void }) {
  const form = useActionForm(item ? updateItemAction.bind(null, item.id) : createItemAction, { onSuccess: onDone });
  // Keep an item's supplier selectable after the supplier is deactivated, so saving does not drop it.
  const supplierOptions =
    item?.supplierId && !suppliers.some((s) => s.id === item.supplierId) ? [...suppliers, { id: item.supplierId, name: `${item.supplierName} (inactive)` }] : suppliers;
  const categoryOptions = [...new Set([...categories, ...SUGGESTED_CATEGORIES])];

  return (
    <Form onSubmit={form.onSubmit} className="flex min-h-0 flex-1 flex-col">
      <DialogHeader>
        <DialogTitle>{item ? `Edit ${item.name}` : "New inventory item"}</DialogTitle>
        <DialogDescription>{item ? "Stock levels change through stock movements, which keep the history." : "A supply the clinic keeps in stock."}</DialogDescription>
      </DialogHeader>
      <DialogBody className="grid gap-4 overflow-y-auto sm:grid-cols-2">
        <datalist id="inv-categories">
          {categoryOptions.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <datalist id="inv-units">
          {SUGGESTED_UNITS.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
        <Field label="Name" htmlFor="it-name" required error={form.error("name")} className="sm:col-span-2">
          <Input id="it-name" name="name" defaultValue={item?.name} placeholder="e.g. Nitrile gloves, medium" autoFocus />
        </Field>
        <Field label="Category" htmlFor="it-category" required error={form.error("category")}>
          <Input id="it-category" name="category" list="inv-categories" defaultValue={item?.category} autoComplete="off" />
        </Field>
        <Field label="Unit" htmlFor="it-unit" required error={form.error("unit")} hint="How it is counted, such as box or piece.">
          <Input id="it-unit" name="unit" list="inv-units" defaultValue={item?.unit} autoComplete="off" />
        </Field>
        <Field label="SKU or product code" htmlFor="it-sku" error={form.error("sku")}>
          <Input id="it-sku" name="sku" defaultValue={item?.sku ?? ""} />
        </Field>
        <Field label="Storage location" htmlFor="it-location" error={form.error("location")}>
          <Input id="it-location" name="location" defaultValue={item?.location ?? ""} placeholder="e.g. Store room, shelf 2" />
        </Field>
        {!item && (
          <Field label="Stock on hand now" htmlFor="it-opening" error={form.error("openingStock")} hint="Recorded as opening stock in the item's history.">
            <Input id="it-opening" name="openingStock" inputMode="decimal" defaultValue="0" />
          </Field>
        )}
        <Field label="Minimum stock" htmlFor="it-min" error={form.error("minStock")} hint="Alert when stock falls to this level. 0 turns the alert off.">
          <Input id="it-min" name="minStock" inputMode="decimal" defaultValue={item ? formatQuantity(item.minStock) : "0"} />
        </Field>
        <Field label={`Purchase price per unit (${currency})`} htmlFor="it-price" error={form.error("purchasePrice")} hint="Updated by each purchase that has a price.">
          <Input id="it-price" name="purchasePrice" inputMode="decimal" defaultValue={item?.purchasePrice ? money(item.purchasePrice).toString() : ""} />
        </Field>
        <Field label="Supplier" htmlFor="it-supplier" error={form.error("supplierId")}>
          <Select id="it-supplier" name="supplierId" defaultValue={item?.supplierId ?? ""}>
            <option value="">No supplier</option>
            {supplierOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Expiry date" htmlFor="it-expiry" error={form.error("expiryDate")} hint="The earliest expiry of the stock on hand, if it expires.">
          <Input id="it-expiry" name="expiryDate" type="date" defaultValue={item?.expiryDate ?? ""} />
        </Field>
        <Field label="Notes" htmlFor="it-notes" error={form.error("notes")} className="sm:col-span-2">
          <Textarea id="it-notes" name="notes" rows={2} defaultValue={item?.notes ?? ""} />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton variant="brand" pending={form.pending}>
          {item ? "Save changes" : "Add item"}
        </SubmitButton>
      </DialogFooter>
    </Form>
  );
}

export type StockItem = { id: string; name: string; unit: string; currentStock: string; purchasePrice: string | null; supplierId: string | null };

const QUANTITY = /^\d{1,10}(\.\d{1,2})?$/;

/** Adds stock (a purchase, or a count correction) or removes it (used, expired, damaged, returned, or a correction). */
type StockProps = { item: StockItem; direction: "in" | "out"; suppliers: SupplierOption[]; currency: string };

export function StockDialog({ compact = false, ...props }: StockProps & { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const adding = props.direction === "in";
  const label = adding ? "Add stock" : "Remove stock";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {compact ? (
          <Button variant="ghost" size="icon-sm" aria-label={`${label}: ${props.item.name}`} title={label}>
            {adding ? <Plus /> : <Minus />}
          </Button>
        ) : (
          <Button variant={adding ? "brand" : "outline"} size="sm">
            {adding ? <Plus /> : <Minus />} {label}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="md">
        <StockForm {...props} label={label} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function StockForm({ item, direction, suppliers, currency, label, onDone }: StockProps & { label: string; onDone: () => void }) {
  const adding = direction === "in";
  const types: readonly MovementType[] = adding ? STOCK_IN_TYPES : STOCK_OUT_TYPES;
  const [type, setType] = useState<MovementType>(types[0]);
  const [quantity, setQuantity] = useState("");
  const form = useActionForm(recordMovementAction.bind(null, item.id), { onSuccess: onDone });
  const current = money(item.currentStock);
  const entered = QUANTITY.test(quantity.trim()) ? money(quantity.trim()) : null;
  const after = entered && (adding ? current.plus(entered) : current.minus(entered));
  const correction = isCorrection(type);

  return (
    <Form onSubmit={form.onSubmit} className="flex min-h-0 flex-1 flex-col">
      <DialogHeader>
        <DialogTitle>
          {label}: {item.name}
        </DialogTitle>
        <DialogDescription>
          {formatQuantity(current)} {item.unit} in stock now.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="grid gap-4 overflow-y-auto sm:grid-cols-2">
        <Field label="Type" htmlFor="stk-type" className="sm:col-span-2" hint={correction ? "For when a shelf count differs from the recorded stock." : undefined}>
          <Select id="stk-type" name="type" value={type} onChange={(e) => setType(e.target.value as MovementType)}>
            {types.map((t) => (
              <option key={t} value={t}>
                {movementTypeLabels[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={`Quantity (${item.unit})`}
          htmlFor="stk-qty"
          required
          error={form.error("quantity")}
          hint={after && (after.isNegative() ? <span className="text-danger">More than the stock on hand</span> : `${formatQuantity(after)} ${item.unit} after this`)}
        >
          <Input id="stk-qty" name="quantity" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} autoFocus />
        </Field>
        {type === "purchase" && (
          <>
            <Field label={`Price per unit (${currency})`} htmlFor="stk-cost" error={form.error("unitCost")}>
              <Input id="stk-cost" name="unitCost" inputMode="decimal" defaultValue={item.purchasePrice ? money(item.purchasePrice).toString() : ""} />
            </Field>
            <Field label="Supplier" htmlFor="stk-supplier" error={form.error("supplierId")}>
              <Select id="stk-supplier" name="supplierId" defaultValue={suppliers.some((s) => s.id === item.supplierId) ? (item.supplierId ?? "") : ""}>
                <option value="">Not recorded</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Bill or invoice number" htmlFor="stk-ref" error={form.error("reference")}>
              <Input id="stk-ref" name="reference" />
            </Field>
            <Field label="Expiry date of this stock" htmlFor="stk-expiry" error={form.error("expiryDate")}>
              <Input id="stk-expiry" name="expiryDate" type="date" />
            </Field>
          </>
        )}
        {type === "return" && (
          <Field label="Return note number" htmlFor="stk-ref" error={form.error("reference")}>
            <Input id="stk-ref" name="reference" />
          </Field>
        )}
        <Field label={correction ? "Reason" : "Notes"} htmlFor="stk-notes" required={correction} error={form.error("notes")} className="sm:col-span-2">
          <Textarea id="stk-notes" name="notes" rows={2} placeholder={correction ? "e.g. Shelf count on 21 Dec" : undefined} />
        </Field>
        {form.formError && !form.error("quantity") && (
          <p className="text-[13px] text-danger sm:col-span-2" role="alert">
            {form.formError}
          </p>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton variant="brand" pending={form.pending}>
          {label}
        </SubmitButton>
      </DialogFooter>
    </Form>
  );
}

export function ItemActiveButton({ id, name, active }: { id: string; name: string; active: boolean }) {
  const toggle = useAction(setItemActiveAction);
  if (!active) {
    return (
      <Button variant="outline" size="sm" disabled={toggle.pending} onClick={() => toggle.execute(id, true)}>
        Reactivate
      </Button>
    );
  }
  return (
    <ConfirmDialog
      title={`Deactivate ${name}`}
      description="It leaves the stock lists and alerts. Its history is kept, and it can be reactivated at any time."
      confirmLabel="Deactivate"
      destructive
      onConfirm={() => toggle.execute(id, false)}
    >
      <Button variant="ghost" size="sm" disabled={toggle.pending}>
        Deactivate
      </Button>
    </ConfirmDialog>
  );
}

export function SupplierEditor({ supplier }: { supplier?: SupplierRow }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {supplier ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Edit supplier ${supplier.name}`}>
            <Pencil />
          </Button>
        ) : (
          <Button variant="outline" size="sm">
            <Plus /> New supplier
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="md">
        <SupplierForm supplier={supplier} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function SupplierForm({ supplier, onDone }: { supplier?: SupplierRow; onDone: () => void }) {
  const form = useActionForm(saveSupplierAction.bind(null, supplier?.id ?? null), { onSuccess: onDone });
  return (
    <Form onSubmit={form.onSubmit} className="flex min-h-0 flex-1 flex-col">
      <DialogHeader>
        <DialogTitle>{supplier ? `Edit ${supplier.name}` : "New supplier"}</DialogTitle>
      </DialogHeader>
      <DialogBody className="grid gap-4 overflow-y-auto sm:grid-cols-2">
        <Field label="Name" htmlFor="sup-name" required error={form.error("name")} className="sm:col-span-2">
          <Input id="sup-name" name="name" defaultValue={supplier?.name} autoFocus />
        </Field>
        <Field label="Contact person" htmlFor="sup-contact" error={form.error("contactPerson")}>
          <Input id="sup-contact" name="contactPerson" defaultValue={supplier?.contactPerson ?? ""} />
        </Field>
        <Field label="Phone" htmlFor="sup-phone" error={form.error("phone")}>
          <Input id="sup-phone" name="phone" type="tel" defaultValue={supplier?.phone ?? ""} />
        </Field>
        <Field label="Email" htmlFor="sup-email" error={form.error("email")} className="sm:col-span-2">
          <Input id="sup-email" name="email" type="email" defaultValue={supplier?.email ?? ""} />
        </Field>
        <Field label="Address" htmlFor="sup-address" error={form.error("address")} className="sm:col-span-2">
          <Input id="sup-address" name="address" defaultValue={supplier?.address ?? ""} />
        </Field>
        <Field label="Notes" htmlFor="sup-notes" error={form.error("notes")} className="sm:col-span-2">
          <Textarea id="sup-notes" name="notes" rows={2} defaultValue={supplier?.notes ?? ""} />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton variant="brand" pending={form.pending}>
          {supplier ? "Save changes" : "Add supplier"}
        </SubmitButton>
      </DialogFooter>
    </Form>
  );
}

export function SupplierActiveButton({ id, name, active }: { id: string; name: string; active: boolean }) {
  const toggle = useAction(setSupplierActiveAction);
  if (!active) {
    return (
      <Button variant="ghost" size="sm" disabled={toggle.pending} onClick={() => toggle.execute(id, true)}>
        Reactivate
      </Button>
    );
  }
  return (
    <ConfirmDialog
      title={`Deactivate ${name}`}
      description="The supplier is no longer offered for new purchases. Items and past purchases keep it."
      confirmLabel="Deactivate"
      destructive
      onConfirm={() => toggle.execute(id, false)}
    >
      <Button variant="ghost" size="sm" disabled={toggle.pending}>
        Deactivate
      </Button>
    </ConfirmDialog>
  );
}
