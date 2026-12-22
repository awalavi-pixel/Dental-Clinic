import { LinkTabs } from "@/components/link-tabs";
import type { Permission } from "@/lib/permissions";

/** Someone who only looks up prices, such as the front desk, has nothing to switch to. */
export function TreatmentTabs({ active, permissions }: { active: "records" | "catalogue"; permissions: Permission[] }) {
  if (!permissions.includes("medical.view")) return null;
  return (
    <LinkTabs
      className="mb-6"
      active={active}
      tabs={[
        { key: "records", label: "Treatment records", href: "/treatments" },
        { key: "catalogue", label: "Catalogue & prices", href: "/treatments/catalogue" },
      ]}
    />
  );
}
