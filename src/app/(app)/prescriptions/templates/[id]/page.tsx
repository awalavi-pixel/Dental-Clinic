import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { can, requireUser } from "@/server/auth";
import { getTemplate, listPrescribedMedicines } from "@/server/services/prescriptions";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { TemplateForm } from "../template-form";

export const metadata: Metadata = { title: "Edit prescription template" };

export default async function EditTemplatePage({ params }: PageProps<"/prescriptions/templates/[id]">) {
  const user = await requireUser();
  if (!can(user, "prescriptions.write")) return <NoAccess what="prescription templates" />;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [template, suggestions] = await Promise.all([getTemplate(id), listPrescribedMedicines()]);
  if (!template) notFound();
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={`Edit "${template.name}"`} description="Changes apply to prescriptions written from now on; issued prescriptions keep what they said." />
      <TemplateForm template={template} suggestions={suggestions} />
    </div>
  );
}
