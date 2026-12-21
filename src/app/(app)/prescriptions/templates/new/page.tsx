import type { Metadata } from "next";
import { can, requireUser } from "@/server/auth";
import { listPrescribedMedicines } from "@/server/services/prescriptions";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { TemplateForm } from "../template-form";

export const metadata: Metadata = { title: "New prescription template" };

export default async function NewTemplatePage() {
  const user = await requireUser();
  if (!can(user, "prescriptions.write")) return <NoAccess what="prescription templates" />;
  const suggestions = await listPrescribedMedicines();
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="New prescription template" description="Medicines and advice prescribed together often, added to a prescription in one step." />
      <TemplateForm template={null} suggestions={suggestions} />
    </div>
  );
}
