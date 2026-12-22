"use client";
import { useState } from "react";
import { Ban, BookmarkPlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, Form, SubmitButton, useAction, useSubmit } from "@/components/form";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ReasonDialog } from "@/components/reason-dialog";
import { cancelPrescriptionAction, deleteTemplateAction, saveAsTemplateAction } from "@/server/actions/prescriptions";
import type { TemplateFormInput } from "@/server/services/prescriptions";

export function CancelPrescriptionButton({ id, rxNumber }: { id: string; rxNumber: string }) {
  return (
    <ReasonDialog
      title={`Cancel ${rxNumber}`}
      description="Issued prescriptions are not edited. This one stays on file marked cancelled with the reason; write a new prescription if the patient needs one."
      confirmLabel="Cancel prescription"
      placeholder="e.g. Wrong dose entered"
      action={(reason) => cancelPrescriptionAction(id, reason)}
    >
      <Button variant="destructive-outline" size="sm">
        <Ban /> Cancel
      </Button>
    </ReasonDialog>
  );
}

type TemplateContent = Omit<TemplateFormInput, "name">;

/** Saves the prescription's medicines, diagnosis and advice as a template under a new name. */
export function SaveAsTemplateButton({ content }: { content: TemplateContent }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <BookmarkPlus /> Save as template
        </Button>
      </DialogTrigger>
      <DialogContent size="sm">
        <TemplateNameForm content={content} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

// Rendered inside DialogContent, which unmounts on close: each opening starts empty, without old errors.
function TemplateNameForm({ content, onDone }: { content: TemplateContent; onDone: () => void }) {
  const [name, setName] = useState("");
  const form = useSubmit(saveAsTemplateAction, { onSuccess: onDone });
  return (
    <Form
      onSubmit={(e) => {
        e.preventDefault();
        form.submit({ ...content, name });
      }}
    >
      <DialogHeader>
        <DialogTitle>Save as template</DialogTitle>
        <DialogDescription>The medicines, diagnosis and advice can then be added to new prescriptions in one step.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Field label="Template name" htmlFor="template-name" required error={form.error("name")}>
          <Input id="template-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. After extraction" autoFocus />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Close
        </Button>
        <SubmitButton variant="brand" pending={form.pending}>
          Save template
        </SubmitButton>
      </DialogFooter>
    </Form>
  );
}

export function DeleteTemplateButton({ id, name }: { id: string; name: string }) {
  const remove = useAction(deleteTemplateAction);
  return (
    <ConfirmDialog
      title={`Delete "${name}"`}
      description="Prescriptions already written from it are not affected."
      confirmLabel="Delete template"
      destructive
      onConfirm={() => remove.execute(id)}
    >
      <Button variant="ghost" size="icon-sm" aria-label={`Delete template ${name}`} disabled={remove.pending}>
        <Trash2 />
      </Button>
    </ConfirmDialog>
  );
}
