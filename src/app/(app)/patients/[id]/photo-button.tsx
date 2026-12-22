"use client";
import { useState } from "react";
import { Camera } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Form, SubmitButton, useAction, useActionForm } from "@/components/form";
import { FileField } from "@/components/file-field";
import { removePatientPhotoAction, savePatientPhotoAction } from "@/server/actions/patients";
import type { StorageStatus } from "@/server/storage";
import { IMAGE_ACCEPT } from "@/lib/files";

/** The patient's avatar, which opens a dialog to add, change or remove the profile photo. */
export function PatientPhotoButton({ patientId, name, photo, storage }: { patientId: string; name: string; photo: string | null; storage: StorageStatus }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="group relative shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          aria-label={photo ? "Change the profile photo" : "Add a profile photo"}
        >
          <Avatar name={name} size="xl" photo={photo} />
          <span className="absolute inset-0 grid place-items-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            <Camera className="size-5" />
          </span>
        </button>
      </DialogTrigger>
      <DialogContent size="sm">
        <PhotoForm patientId={patientId} photo={photo} storage={storage} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

// Rendered inside DialogContent, which unmounts on close: each opening starts without a chosen file or old errors.
function PhotoForm({ patientId, photo, storage, onDone }: { patientId: string; photo: string | null; storage: StorageStatus; onDone: () => void }) {
  const form = useActionForm(savePatientPhotoAction.bind(null, patientId), { onSuccess: onDone });
  const remove = useAction(removePatientPhotoAction, { onSuccess: onDone });
  return (
    <Form onSubmit={form.onSubmit}>
      <DialogHeader>
        <DialogTitle>{photo ? "Change the profile photo" : "Add a profile photo"}</DialogTitle>
        <DialogDescription>It helps the front desk recognise the patient. It is cropped to a square around the face.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <FileField id="patient-photo" name="photo" label="Photo" what="photos" hint="A JPEG, PNG or WebP image." accept={IMAGE_ACCEPT} error={form.error("photo")} storage={storage} required />
      </DialogBody>
      <DialogFooter>
        {photo && (
          <Button variant="ghost" className="mr-auto text-danger" disabled={remove.pending || form.pending} onClick={() => remove.execute(patientId)}>
            Remove photo
          </Button>
        )}
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton variant="brand" pending={form.pending} disabled={!storage.ready || remove.pending}>
          Save photo
        </SubmitButton>
      </DialogFooter>
    </Form>
  );
}
