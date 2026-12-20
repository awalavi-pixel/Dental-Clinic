import { LinkTabs } from "@/components/link-tabs";

export function TreatmentTabs({ active, canManageCatalogue }: { active: "records" | "catalogue"; canManageCatalogue: boolean }) {
  return (
    <LinkTabs
      className="mb-6"
      active={active}
      tabs={[
        { key: "records", label: "Treatment records", href: "/treatments" },
        { key: "catalogue", label: canManageCatalogue ? "Catalogue & prices" : "Catalogue", href: "/treatments/catalogue" },
      ]}
    />
  );
}
