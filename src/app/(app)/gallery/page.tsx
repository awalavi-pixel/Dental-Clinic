import Link from "@/components/link";
import type { Metadata } from "next";
import { Images } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { listGallery, listGalleryTreatments, type GalleryCase } from "@/server/services/documents";
import { storageStatus } from "@/server/storage";
import { Alert } from "@/components/alert";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { SelectParam } from "@/components/url-filters";
import { formatDate } from "@/lib/dates";
import { readUuid } from "@/lib/search-params";
import { formatTeeth, type ToothNotation } from "@/lib/teeth";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Before & After" };

export default async function GalleryPage({ searchParams }: PageProps<"/gallery">) {
  const user = await requireUser();
  if (!can(user, "documents.view")) return <NoAccess what="the before & after gallery" />;
  const sp = await searchParams;
  const treatmentId = readUuid(sp, "treatment");
  const [cases, treatments, settings] = await Promise.all([listGallery({ treatmentId }), listGalleryTreatments(), getSettings()]);
  const notation = settings.toothNumbering as ToothNotation;

  return (
    <>
      <PageHeader
        title="Before & After"
        description="Treatment results that patients agreed to show. A photo appears here only once it is approved under the patient's signed consent to photo use; patient names are never shown."
      />
      {treatments.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <SelectParam name="treatment" placeholder="All treatments" options={treatments.map((t) => ({ value: t.id, label: t.name }))} className="sm:w-56" />
          <p className="text-[13px] text-muted-foreground">{pluralize(cases.length, "case")}</p>
        </div>
      )}
      {!storageStatus().ready ? (
        <Alert variant="warning" title="File storage is not configured">
          The gallery cannot show photos until it is set up. See the README (File storage).
        </Alert>
      ) : cases.length === 0 ? (
        <Card>
          <EmptyState
            icon={Images}
            title={treatmentId ? "No cases for this treatment" : "No approved photos yet"}
            description="Upload before and after photos in a patient's Documents & X-rays, record the patient's signed consent to photo use, then approve the photos for the gallery."
          />
        </Card>
      ) : (
        <ul className="grid gap-5 lg:grid-cols-2">
          {cases.map((c) => (
            <CaseCard key={c.key} entry={c} notation={notation} canOpenPatient={can(user, "patients.view")} />
          ))}
        </ul>
      )}
    </>
  );
}

function CaseCard({ entry, notation, canOpenPatient }: { entry: GalleryCase; notation: ToothNotation; canOpenPatient: boolean }) {
  const title = entry.procedureName ?? "Treatment photos";
  const detail = [entry.procedureTeeth.length ? `Tooth ${formatTeeth(entry.procedureTeeth, notation)}` : null, entry.procedureDate ? formatDate(entry.procedureDate) : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <li>
      <Card className="overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold tracking-tight">{title}</h2>
            {detail && <p className="mt-0.5 text-[13px] text-muted-foreground">{detail}</p>}
          </div>
          {canOpenPatient && (
            <Link href={`/patients/${entry.patientId}?tab=documents&docs=photos`} className="shrink-0 text-[13px] font-medium text-brand hover:underline">
              Patient file
            </Link>
          )}
        </div>
        <div className="grid grid-cols-2 gap-px border-t border-border bg-border">
          <PhotoColumn label="Before" photos={entry.before} />
          <PhotoColumn label="After" photos={entry.after} />
        </div>
      </Card>
    </li>
  );
}

function PhotoColumn({ label, photos }: { label: string; photos: GalleryCase["before"] }) {
  return (
    <div className="bg-card p-3">
      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      {photos.length === 0 ? (
        <div className="grid aspect-[4/3] place-items-center rounded-lg border border-dashed border-border text-xs text-muted-foreground">No {label.toLowerCase()} photo</div>
      ) : (
        <div className="space-y-2">
          {photos.map((p) => (
            <a key={p.id} href={`/documents/${p.id}`} target="_blank" rel="noreferrer" className="block" aria-label={`Open ${label.toLowerCase()} photo: ${p.title}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- private files: next/image would keep copies in its cache, outside the permission check */}
              <img src={`/documents/${p.id}/preview`} alt="" loading="lazy" decoding="async" className="aspect-[4/3] w-full rounded-lg bg-subtle object-contain" />
              <span className="mt-1 block text-[11px] text-muted-foreground">{formatDate(p.takenOn)}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
