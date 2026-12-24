import Link from "@/components/link";
import { cn } from "@/lib/utils";

export type LinkTab = { key: string; label: string; href: string; count?: number | null };

export function LinkTabs({ tabs, active, className }: { tabs: LinkTab[]; active: string; className?: string }) {
  return (
    <nav className={cn("-mb-px flex gap-1 overflow-x-auto border-b border-border", className)} aria-label="Sections">
      {tabs.map((tab) => {
        const isActive = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            scroll={false}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "relative inline-flex h-10 shrink-0 items-center gap-2 px-2 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground",
              isActive && "text-foreground after:absolute after:inset-x-1.5 after:-bottom-px after:h-0.5 after:rounded-full after:bg-brand",
            )}
          >
            {tab.label}
            {tab.count != null && (
              <span className="rounded-full bg-muted px-1.5 py-px text-[11px] tabular-nums text-muted-foreground">{tab.count}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
