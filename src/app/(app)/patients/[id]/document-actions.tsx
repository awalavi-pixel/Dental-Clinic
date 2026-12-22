"use client";
import { useState } from "react";
import { FileSignature, Pencil, ShieldCheck, ShieldX, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, Form, SubmitButton, useAction, useActionForm } from "@/components/form";
import { FileField } from "@/components/file-field";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ReasonDialog } from "@/components/reason-dialog";
import {
  recordConsentAction,
  removeDocumentAction,
  setMarketingApprovalAction,
  updateDocumentAction,
  uploadDocumentAction,
  withdrawConsentAction,
} from "@/server/actions/documents";
import type { PatientDocument, PatientProcedure } from "@/server/services/documents";
import type { StorageStatus } from "@/server/storage";
import { formatDate } from "@/lib/dates";
import { CONSENT_TYPES, describeProcedure, UPLOAD_CATEGORIES } from "@/lib/documents";
import { formatFileSize, MAX_UPLOAD_BYTES } from "@/lib/files";
import { consentTypeLabels, documentCategoryLabels } from "@/lib/labels";
import type { ToothNotation } from "@/lib/teeth";

type EditableDocument = Pick<PatientDocument, "id" | "category" | "title" | "takenOn" | "treatmentRecordId" | "notes">;

type FormProps = { today: string; procedures: PatientProcedure[]; notation: ToothNotation };

/** What the form works on: a new upload to the patient's file, or the details of a document. */
type Target = { patientId: string; storage: StorageStatus } | { document: EditableDocument };

export function UploadDocumentButton({ patientId, storage, ...props }: FormProps & { patientId: string; storage: StorageStatus }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="brand" size="sm">
          <Upload /> Upload
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DocumentForm {...props} target={{ patientId, storage }} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

export function EditDocumentButton({ document, ...props }: FormProps & { document: EditableDocument }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Edit details: ${document.title}`}>
          <Pencil />
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DocumentForm {...props} target={{ document }} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

// Rendered inside DialogContent, which unmounts on close: each opening starts from the saved values, without old errors.
function DocumentForm({ target, today, procedures, notation, onDone }: FormProps & { target: Target; onDone: () => void }) {
  const document = "document" in target ? target.document : null;
  const upload = "storage" in target ? target : null;
  const form = useActionForm("document" in target ? updateDocumentAction.bind(null, target.document.id) : uploadDocumentAction.bind(null, target.patientId), { onSuccess: onDone });
  return (
    <Form onSubmit={form.onSubmit} className="flex min-h-0 flex-1 flex-col">
      <DialogHeader>
        <DialogTitle>{document ? "Edit document details" : "Upload a document"}</DialogTitle>
        <DialogDescription>{document ? "The file itself stays as uploaded. The change is kept in the audit log." : "X-rays, reports, treatment photos and other papers for this patient's file."}</DialogDescription>
      </DialogHeader>
      <DialogBody className="grid gap-4 overflow-y-auto sm:grid-cols-2">
        {upload && (
          <FileField
            id="doc-file"
            name="file"
            label="File"
            what="documents"
            hint={`A JPEG, PNG or WebP image, or a PDF, up to ${formatFileSize(MAX_UPLOAD_BYTES)}.`}
            error={form.error("file")}
            storage={upload.storage}
            required
            className="sm:col-span-2"
          />
        )}
        <Field label="What is it" htmlFor="doc-category" required error={form.error("category")}>
          <Select id="doc-category" name="category" defaultValue={document?.category ?? ""}>
            <option value="" disabled>
              Choose a type
            </option>
            {UPLOAD_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {documentCategoryLabels[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Date taken or issued" htmlFor="doc-date" required error={form.error("takenOn")}>
          <Input id="doc-date" name="takenOn" type="date" max={today} defaultValue={document?.takenOn ?? today} />
        </Field>
        <Field label="Title" htmlFor="doc-title" required error={form.error("title")} className="sm:col-span-2">
          <Input id="doc-title" name="title" defaultValue={document?.title} placeholder="e.g. OPG, Periapical X-ray of 36, Blood test report" />
        </Field>
        {procedures.length > 0 && (
          <Field
            label="Procedure"
            htmlFor="doc-procedure"
            error={form.error("treatmentRecordId")}
            hint="Link the before and after photos of a treatment to its procedure: the gallery shows them side by side."
            className="sm:col-span-2"
          >
            <Select id="doc-procedure" name="treatmentRecordId" defaultValue={document?.treatmentRecordId ?? ""}>
              <option value="">Not linked to a procedure</option>
              {procedures.map((p) => (
                <option key={p.id} value={p.id}>
                  {describeProcedure(p, notation)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Notes" htmlFor="doc-notes" error={form.error("notes")} className="sm:col-span-2">
          <Textarea id="doc-notes" name="notes" rows={2} defaultValue={document?.notes ?? ""} />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton variant="brand" pending={form.pending} disabled={upload ? !upload.storage.ready : false}>
          {document ? "Save changes" : "Upload"}
        </SubmitButton>
      </DialogFooter>
    </Form>
  );
}

export function RemoveDocumentButton({ id, title }: { id: string; title: string }) {
  return (
    <ReasonDialog
      title="Remove this document?"
      description={`"${title}" leaves the patient's documents and the gallery. It stays in the records, marked removed, with your reason.`}
      confirmLabel="Remove document"
      placeholder="e.g. Uploaded to the wrong patient"
      action={(reason) => removeDocumentAction(id, reason)}
    >
      <Button variant="ghost" size="icon-sm" aria-label={`Remove document: ${title}`}>
        <Trash2 />
      </Button>
    </ReasonDialog>
  );
}

/** Approves a treatment photo for the gallery, under the patient's consent to photo use (checked again on the server). */
export function ApproveForGalleryButton({ id, title, consentDate }: { id: string; title: string; consentDate: string }) {
  const run = useAction(setMarketingApprovalAction);
  return (
    <ConfirmDialog
      title="Approve this photo for marketing?"
      description={`"${title}" will appear in the clinic's before & after gallery and may be used in marketing and public display, as the patient's signed consent of ${formatDate(consentDate)} allows.`}
      confirmLabel="Approve photo"
      onConfirm={() => run.execute(id, true)}
    >
      <Button variant="outline" size="sm" disabled={run.pending} aria-label={`Approve for the gallery: ${title}`}>
        <ShieldCheck /> Approve for gallery
      </Button>
    </ConfirmDialog>
  );
}

export function TakeOutOfGalleryButton({ id, title }: { id: string; title: string }) {
  const run = useAction(setMarketingApprovalAction);
  return (
    <Button variant="ghost" size="sm" disabled={run.pending} onClick={() => run.execute(id, false)} aria-label={`Take out of the gallery: ${title}`}>
      <ShieldX /> Take out of gallery
    </Button>
  );
}

export function RecordConsentButton({ patientId, today, storage }: { patientId: string; today: string; storage: StorageStatus }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <FileSignature /> Record consent
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <ConsentForm patientId={patientId} today={today} storage={storage} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ConsentForm({ patientId, today, storage, onDone }: { patientId: string; today: string; storage: StorageStatus; onDone: () => void }) {
  const form = useActionForm(recordConsentAction.bind(null, patientId), { onSuccess: onDone });
  return (
    <Form onSubmit={form.onSubmit} className="flex min-h-0 flex-1 flex-col">
      <DialogHeader>
        <DialogTitle>Record a consent</DialogTitle>
        <DialogDescription>A consent is recorded with the form the patient signed, which is filed among their documents.</DialogDescription>
      </DialogHeader>
      <DialogBody className="grid gap-4 overflow-y-auto sm:grid-cols-2">
        <Field label="Consent to" htmlFor="consent-type" required error={form.error("type")}>
          <Select id="consent-type" name="type" defaultValue="">
            <option value="" disabled>
              Choose what was signed
            </option>
            {CONSENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {consentTypeLabels[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Date signed" htmlFor="consent-date" required error={form.error("grantedOn")}>
          <Input id="consent-date" name="grantedOn" type="date" max={today} defaultValue={today} />
        </Field>
        <FileField
          id="consent-form"
          name="form"
          label="Signed form"
          what="consent forms"
          hint={`A scan or photo of the signed form, up to ${formatFileSize(MAX_UPLOAD_BYTES)}.`}
          error={form.error("form")}
          storage={storage}
          required
          className="sm:col-span-2"
        />
        <Field label="Notes" htmlFor="consent-notes" error={form.error("notes")} className="sm:col-span-2">
          <Textarea id="consent-notes" name="notes" rows={2} placeholder="e.g. For implant surgery at 36, or where photos may be shown" />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton variant="brand" pending={form.pending} disabled={!storage.ready}>
          Record consent
        </SubmitButton>
      </DialogFooter>
    </Form>
  );
}

export function WithdrawConsentButton({ id, type }: { id: string; type: string }) {
  return (
    <ReasonDialog
      title="Withdraw this consent?"
      description={
        type === "marketing_photos"
          ? "The consent stays in the records, marked withdrawn, with the signed form. Unless another consent to photo use is on file, all of this patient's photos leave the gallery."
          : "The consent stays in the records, marked withdrawn, with the signed form."
      }
      confirmLabel="Withdraw consent"
      placeholder="e.g. The patient asked by phone on 3 January"
      action={(reason) => withdrawConsentAction(id, reason)}
    >
      <Button variant="ghost" size="sm" aria-label={`Withdraw consent: ${consentTypeLabels[type]}`}>
        Withdraw
      </Button>
    </ReasonDialog>
  );
}
