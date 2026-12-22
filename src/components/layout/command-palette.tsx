"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { Dialog as D } from "radix-ui";
import {
  CalendarClock,
  CornerDownLeft,
  CreditCard,
  History,
  LoaderCircle,
  Package,
  Pill,
  Receipt,
  Search,
  Stethoscope,
  Tag,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { globalSearch } from "@/server/actions/search";
import type { SearchGroup, SearchResult } from "@/lib/search-types";
import type { Permission } from "@/lib/permissions";
import { QUICK_ACTIONS } from "@/lib/quick-actions";
import { useLiveSearch } from "../use-live-search";

const groupIcons: Record<SearchGroup, LucideIcon> = {
  Patients: Users,
  "Price list": Tag,
  Appointments: CalendarClock,
  Visits: History,
  Treatments: Stethoscope,
  Invoices: Receipt,
  Payments: CreditCard,
  Prescriptions: Pill,
  Staff: UserCog,
  Inventory: Package,
  Expenses: Wallet,
};

const keyOf = (result: SearchResult) => `${result.group}-${result.id}`;

export function CommandPalette({ permissions }: { permissions: Permission[] }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-11 w-full max-w-[560px] cursor-text items-center gap-3 rounded-xl border border-border bg-card px-3.5 text-left text-sm text-muted-foreground shadow-xs transition hover:border-input"
      >
        <Search className="size-[18px] shrink-0" />
        <span className="truncate">Search patients, treatments, invoices or anything…</span>
        <kbd className="ml-auto hidden shrink-0 rounded-md border border-border bg-muted px-1.5 py-0.5 font-sans text-[11px] font-medium sm:block">
          ⌘ K
        </kbd>
      </button>
      <D.Root open={open} onOpenChange={setOpen}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] data-[state=open]:animate-fade-in" />
          <D.Content
            aria-describedby={undefined}
            className="fixed left-1/2 top-[12vh] z-50 w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-popover shadow-pop outline-none data-[state=open]:animate-scale-in"
          >
            <D.Title className="sr-only">Search</D.Title>
            <SearchPanel permissions={permissions} onClose={() => setOpen(false)} />
          </D.Content>
        </D.Portal>
      </D.Root>
    </>
  );
}

/** Only there while the dialog is open, so every search starts empty. */
function SearchPanel({ permissions, onClose }: { permissions: Permission[]; onClose: () => void }) {
  const router = useRouter();
  const go = (href: string) => {
    onClose();
    router.push(href);
  };
  const { query, results, pending, isLongEnough, foundNothing, list, input } = useLiveSearch({
    search: globalSearch,
    keyOf,
    isExact: (result) => Boolean(result.isExact),
    onChoose: (result) => go(result.href),
  });
  const groups = [...new Set(results.map((r) => r.group))].map((group) => ({ group, items: results.filter((r) => r.group === group) }));

  return (
    <Command label="Global search" {...list}>
      <div className="flex items-center gap-3 border-b border-border px-4">
        {pending ? <LoaderCircle className="size-[18px] animate-spin text-muted-foreground" /> : <Search className="size-[18px] text-muted-foreground" />}
        <Command.Input
          autoFocus
          {...input}
          placeholder="Name, patient ID, phone, invoice no., treatment, month (e.g. December 2026)…"
          className="h-14 w-full bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
        />
        <kbd className="rounded-md border border-border bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">Esc</kbd>
      </div>
      <Command.List className="max-h-[min(60vh,520px)] overflow-y-auto p-2">
        {!isLongEnough ? (
          <Command.Group heading="Quick actions" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground">
            {QUICK_ACTIONS
              .filter((a) => permissions.includes(a.permission))
              .map((a) => (
                <PaletteItem key={a.href} value={a.label} onSelect={() => go(a.href)} icon={a.icon} title={a.label} />
              ))}
          </Command.Group>
        ) : (
          <>
            {foundNothing && (
              <div className="px-4 py-10 text-center text-sm text-muted-foreground">No matches for “{query.trim()}”.</div>
            )}
            {groups.map(({ group, items }) => (
              <Command.Group
                key={group}
                heading={group}
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {items.map((r) => (
                  <PaletteItem
                    key={keyOf(r)}
                    value={keyOf(r)}
                    onSelect={() => go(r.href)}
                    icon={groupIcons[group]}
                    title={r.title}
                    subtitle={r.subtitle}
                    meta={r.meta}
                  />
                ))}
              </Command.Group>
            ))}
          </>
        )}
      </Command.List>
      <div className="flex items-center gap-4 border-t border-border bg-subtle px-4 py-2 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <CornerDownLeft className="size-3" /> open
        </span>
        <span>↑↓ navigate</span>
        <span className="ml-auto">Searches the live clinic database</span>
      </div>
    </Command>
  );
}

function PaletteItem({
  value,
  onSelect,
  icon: Icon,
  title,
  subtitle,
  meta,
}: {
  value: string;
  onSelect: () => void;
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  meta?: string;
}) {
  return (
    <Command.Item
      value={value}
      onSelect={onSelect}
      className="flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm aria-selected:bg-accent"
    >
      <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-card text-muted-foreground">
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        {subtitle && <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>}
      </span>
      {meta && <span className="shrink-0 text-xs text-muted-foreground">{meta}</span>}
    </Command.Item>
  );
}
