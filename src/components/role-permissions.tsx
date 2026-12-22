import { Check } from "lucide-react";
import { isChoiceFor, PERMISSION_GROUPS, PERMISSIONS, type Permission, type Role } from "@/lib/permissions";
import { cn } from "@/lib/utils";

/** What a role may do, grouped as in Settings → Roles & permissions. */
export function RolePermissionList({ role, permissions, className }: { role: Role; permissions: readonly Permission[]; className?: string }) {
  if (role === "owner") {
    return <p className={cn("text-[13px] text-muted-foreground", className)}>Full access to everything, including staff accounts, clinic settings and the audit log.</p>;
  }
  const granted = new Set(permissions);
  const groups = PERMISSION_GROUPS.map((g) => ({ label: g.label, items: g.permissions.filter((p) => granted.has(p) && isChoiceFor(role, p)) })).filter((g) => g.items.length > 0);
  if (groups.length === 0) return <p className={cn("text-[13px] text-muted-foreground", className)}>This role has no permissions.</p>;
  return (
    <div className={cn("grid gap-x-6 gap-y-4 sm:grid-cols-2", className)}>
      {groups.map((g) => (
        <div key={g.label}>
          <p className="text-xs font-medium text-muted-foreground">
            {g.label}
            {g.label === "Clinical" && !granted.has("records.all") && ", own patients only"}
          </p>
          <ul className="mt-1.5 space-y-1 text-[13px]">
            {g.items.map((p) => (
              <li key={p} className="flex gap-2">
                <Check aria-hidden className="mt-0.5 size-3.5 shrink-0 text-success" />
                {PERMISSIONS[p]}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
