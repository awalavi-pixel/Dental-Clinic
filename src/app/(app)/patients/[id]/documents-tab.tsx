import Link from "@/components/link";
import { FileText, FolderOpen } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import { listPatientConsents, listPatientDocuments, listPatientProcedures, type PatientConsent, type PatientDocument, type PatientProcedure } from "@/server/services/documents";
import type { ClinicSettings } from "@/server/services/settings";
import { storageStatus, type StorageStatus } from "@/server/storage";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/alert";
import { EmptyState } from "@/components/empty-state";
import { formatDate, formatDateTime, today } from "@/lib/dates";
import { isPhotoCategory, type DocumentCategory } from "@/lib/documents";
import { formatFileSize, UPLOAD_TYPE_LABELS } from "@/lib/files";
import { consentTypeLabels, documentCategoryLabels } from "@/lib/labels";
import { formatTeeth, type ToothNotation } from "@/lib/teeth";
import { cn } from "@/lib/utils";
import {
  ApproveForGalleryButton,
  EditDocumentButton,
  RecordConsentButton,
  RemoveDocumentButton,
  TakeOutOfGalleryButton,
  UploadDocumentButton,
  WithdrawConsentButton,
} from "./document-actions";

const VIEWS: { key: string; label: string; categories: DocumentCategory[] | null }[] = [
  { key: "all", label: "All", categories: null },
  { key: "xray", label: "X-rays", categories: ["xray"] },
  { key: "photos", label: "Treatment photos", categories: ["photo_before", "photo_after"] },
  { key: "report", label: "Reports", categories: ["report"] },
  { key: "prescription", label: "Prescriptions", categories: ["prescription"] },
  { key: "consent", label: "Consent forms", categories: ["consent"] },
  { key: "other", label: "Other", categories: ["other"] },
];

function inView(categories: DocumentCategory[] | null, doc: PatientDocument): boolean {
  return categories === null || categories.includes(doc.category);
}

export async function DocumentsTab({
  patientId,
  user,
  settings,
  active,
  view,
}: {
  patientId: string;
  user: CurrentUser;
  settings: ClinicSettings;
  active: boolean;
  view: string | null;
}) {
  const canManage = active && can(user, "documents.upload");
  const [all, consents, procedures] = await Promise.all([
    listPatientDocuments(patientId),
    listPatientConsents(patientId),
    canManage ? listPatientProcedures(patientId) : Promise.resolve([]),
  ]);
  const storage = storageStatus();
  const now = today(settings.timezone);
  const notation = settings.toothNumbering as ToothNotation;
  const current = all.filter((d) => !d.deletedAt);
  const removed = all.filter((d) => d.deletedAt);
  // Newest first, so this is the latest consent to photo use still on file.
  const photoConsent = consents.find((c) => c.type === "marketing_photos" && !c.revokedAt) ?? null;

  const tabs = VIEWS.map((v) => ({ ...v, count: current.filter((d) => inView(v.categories, d)).length })).filter((v) => v.key === "all" || v.count > 0);
  const selectedView = view === "removed" && removed.length > 0 ? null : (tabs.find((v) => v.key === view) ?? tabs[0]);
  const shown = selectedView ? current.filter((d) => inView(selectedView.categories, d)) : removed;
  const hasPhotos = current.some((d) => isPhotoCategory(d.category));
  const href = (key: string) => `/patients/${patientId}?tab=documents${key === "all" ? "" : `&docs=${key}`}`;
  const formProps = { today: now, procedures, notation };

  return (
    <div className="space-y-6">
      {storage.error ? (
        <Alert variant="danger" title="File storage is set up incorrectly">
          {storage.error}
        </Alert>
      ) : (
        !storage.ready && (
          <Alert variant="warning" title="File storage is not configured">
            Documents cannot be uploaded or opened until it is set up. See the README (File storage).
          </Alert>
        )
      )}

      <section className="space-y-4" aria-label="Documents">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav className="flex flex-wrap gap-1.5" aria-label="Document types">
            {tabs.map((v) => (
              <Pill key={v.key} href={href(v.key)} active={selectedView?.key === v.key} label={v.label} count={v.count} />
            ))}
            {removed.length > 0 && <Pill href={href("removed")} active={!selectedView} label="Removed" count={removed.length} />}
          </nav>
          {canManage && <UploadDocumentButton patientId={patientId} storage={storage} {...formProps} />}
        </div>

        {canManage && hasPhotos && !photoConsent && selectedView && (selectedView.key === "all" || selectedView.key === "photos") && (
          <Alert variant="info">To use this patient&apos;s photos in the before &amp; after gallery, first record their signed consent to photo use under Consents.</Alert>
        )}

        {shown.length === 0 ? (
          <Card>
            <EmptyState
              icon={FolderOpen}
              title={current.length === 0 ? "No documents yet" : `No ${selectedView?.label.toLowerCase() ?? "documents"}`}
              description="X-rays, medical reports, treatment photos, prescriptions and signed consent forms of this patient appear here."
              action={canManage && current.length === 0 ? <UploadDocumentButton patientId={patientId} storage={storage} {...formProps} /> : undefined}
            />
          </Card>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {shown.map((doc) => (
              <DocumentCard
                key={doc.id}
                doc={doc}
                preview={doc.hasPreview && storage.ready}
                canManage={canManage}
                photoConsent={photoConsent}
                formProps={formProps}
                timeZone={settings.timezone}
                notation={notation}
              />
            ))}
          </ul>
        )}
      </section>

      <ConsentsCard consents={consents} patientId={patientId} canManage={canManage} today={now} storage={storage} timeZone={settings.timezone} />
    </div>
  );
}

function Pill({ href, active, label, count }: { href: string; active: boolean; label: string; count: number }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors",
        active ? "border-brand bg-brand/10 text-foreground" : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
      )}
    >
      {label}
      <span className="tabular-nums text-xs text-muted-foreground">{count}</span>
    </Link>
  );
}

function DocumentCard({
  doc,
  preview,
  canManage,
  photoConsent,
  formProps,
  timeZone,
  notation,
}: {
  doc: PatientDocument;
  /** Whether to show the image preview: there is one, and storage can serve it. */
  preview: boolean;
  canManage: boolean;
  photoConsent: PatientConsent | null;
  formProps: { today: string; procedures: PatientProcedure[]; notation: ToothNotation };
  timeZone: string;
  notation: ToothNotation;
}) {
  const removed = !!doc.deletedAt;
  const editable = canManage && !removed && doc.category !== "consent";
  const xray = doc.category === "xray";
  return (
    <li className={cn("flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-card", removed && "opacity-75")}>
      <a
        href={`/documents/${doc.id}`}
        target="_blank"
        rel="noreferrer"
        aria-label={`Open ${doc.title}`}
        className={cn("relative block aspect-video overflow-hidden border-b border-border sm:aspect-[4/3]", xray ? "bg-neutral-950" : "bg-subtle")}
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- private files: next/image would keep copies in its cache, outside the permission check
          <img src={`/documents/${doc.id}/preview`} alt="" loading="lazy" decoding="async" className={cn("size-full", xray ? "object-contain" : "object-cover")} />
        ) : (
          <span className="flex size-full flex-col items-center justify-center gap-2 text-muted-foreground">
            <FileText className="size-8" strokeWidth={1.5} />
            <span className="text-xs font-medium">{UPLOAD_TYPE_LABELS[doc.mimeType]}</span>
          </span>
        )}
        {doc.approvedForMarketing && (
          <Badge tone="green" className="absolute left-2 top-2 shadow-sm">
            In the gallery
          </Badge>
        )}
      </a>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium" title={doc.title}>
              {doc.title}
            </p>
            <p className="text-xs text-muted-foreground">
              {documentCategoryLabels[doc.category]} · {formatDate(doc.takenOn)}
            </p>
          </div>
          {editable && (
            <div className="-mr-1.5 -mt-1 flex shrink-0">
              <EditDocumentButton document={doc} {...formProps} />
              <RemoveDocumentButton id={doc.id} title={doc.title} />
            </div>
          )}
        </div>
        {doc.procedureName && (
          <p className="truncate text-xs" title={doc.procedureName}>
            {doc.procedureName}
            {doc.procedureTeeth?.length ? `, tooth ${formatTeeth(doc.procedureTeeth, notation)}` : ""}
            {doc.procedureDate ? ` · ${formatDate(doc.procedureDate)}` : ""}
          </p>
        )}
        {doc.notes && <p className="line-clamp-2 text-xs text-muted-foreground">{doc.notes}</p>}
        <p className="mt-auto pt-1 text-[11px] text-muted-foreground">
          {UPLOAD_TYPE_LABELS[doc.mimeType]} · {formatFileSize(doc.sizeBytes)}
          {doc.uploadedByName ? ` · ${doc.uploadedByName}` : ""}
        </p>
        {removed && (
          <p className="text-xs text-danger">
            Removed {formatDateTime(doc.deletedAt, timeZone)}
            {doc.deletedByName ? ` by ${doc.deletedByName}` : ""}: {doc.deleteReason}
          </p>
        )}
        {canManage && !removed && isPhotoCategory(doc.category) && (doc.approvedForMarketing || photoConsent) && (
          <div className="-ml-2 pt-1">
            {doc.approvedForMarketing ? (
              <TakeOutOfGalleryButton id={doc.id} title={doc.title} />
            ) : (
              photoConsent && <ApproveForGalleryButton id={doc.id} title={doc.title} consentDate={photoConsent.grantedOn} />
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function ConsentsCard({
  consents,
  patientId,
  canManage,
  today,
  storage,
  timeZone,
}: {
  consents: PatientConsent[];
  patientId: string;
  canManage: boolean;
  today: string;
  storage: StorageStatus;
  timeZone: string;
}) {
  return (
    <Card>
      <CardHeader className="flex-wrap">
        <div className="min-w-0 flex-1 basis-72">
          <CardTitle>Consents</CardTitle>
          <CardDescription>Each consent is kept with the form the patient signed. Photos can be used for marketing only while a consent to photo use is on file.</CardDescription>
        </div>
        {canManage && <RecordConsentButton patientId={patientId} today={today} storage={storage} />}
      </CardHeader>
      <CardContent>
        {consents.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">No consents recorded.</p>
        ) : (
          <ul className="divide-y divide-border">
            {consents.map((c) => (
              <li key={c.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[13px] font-medium">{consentTypeLabels[c.type]}</p>
                    {c.revokedAt ? <Badge tone="red">Withdrawn</Badge> : <Badge tone="green">On file</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Signed {formatDate(c.grantedOn)}
                    {c.recordedByName ? ` · recorded by ${c.recordedByName}` : ""} ·{" "}
                    <a href={`/documents/${c.documentId}`} target="_blank" rel="noreferrer" className="font-medium text-brand hover:underline">
                      Signed form
                    </a>
                  </p>
                  {c.notes && <p className="text-xs">{c.notes}</p>}
                  {c.revokedAt && (
                    <p className="text-xs text-danger">
                      Withdrawn {formatDateTime(c.revokedAt, timeZone)}
                      {c.revokedByName ? ` by ${c.revokedByName}` : ""}: {c.revokeReason}
                    </p>
                  )}
                </div>
                {canManage && !c.revokedAt && <WithdrawConsentButton id={c.id} type={c.type} />}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
