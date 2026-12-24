import type { Metadata } from "next";
import Link from "@/components/link";
import { can, requireUser } from "@/server/auth";
import { getMergeSummary } from "@/server/services/patients";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { readUuid } from "@/lib/search-params";
import { MergeForm } from "./merge-form";

export const metadata: Metadata = { title: "Merge duplicate patients" };

export default async function MergePatientsPage({ searchParams }: PageProps<"/patients/merge">) {
  const user = await requireUser();
  if (!can(user, "patients.merge")) return <NoAccess what="patient merging" />;
  const primaryId = readUuid(await searchParams, "primary");
  const primary = primaryId ? await getMergeSummary(primaryId) : null;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow={
          <Link href="/patients" className="hover:text-foreground">
            Patients
          </Link>
        }
        title="Merge duplicate patients"
        description="Moves every appointment, visit, treatment, invoice, payment, document and note from the duplicate onto the record you keep. Nothing is deleted; the duplicate is archived with a link to the kept record."
      />
      <MergeForm initialPrimary={primary && !primary.deletedAt ? primary : null} />
    </div>
  );
}
