"use client";
import { useRef } from "react";
import { Pin, PinOff, Trash } from "lucide-react";
import { Checkbox, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { Field, Form, SubmitButton, useAction, useActionForm } from "@/components/form";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { addNote, removeNote, toggleNotePin } from "@/server/actions/patients";

export function NoteComposer({ patientId }: { patientId: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const form = useActionForm(addNote.bind(null, patientId), { onSuccess: () => formRef.current?.reset() });
  return (
    <Form ref={formRef} onSubmit={form.onSubmit} className="space-y-3">
      <Field label="Add a note" htmlFor="note-body" error={form.error("body")}>
        <Textarea id="note-body" name="body" rows={4} placeholder="e.g. Prefers evening appointments; anxious about injections" />
      </Field>
      <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <Checkbox name="pinned" /> Pin to the patient overview
      </label>
      <SubmitButton pending={form.pending} className="w-full">
        Save note
      </SubmitButton>
    </Form>
  );
}

export function NoteActions({ noteId, pinned, canRemove }: { noteId: string; pinned: boolean; canRemove: boolean }) {
  const pin = useAction(toggleNotePin);
  const remove = useAction(removeNote);
  return (
    <div className="flex shrink-0 items-start gap-1">
      <Tooltip content={pinned ? "Unpin" : "Pin to overview"}>
        <Button variant="ghost" size="icon-sm" disabled={pin.pending} onClick={() => pin.execute(noteId, !pinned)} aria-label={pinned ? "Unpin note" : "Pin note"}>
          {pinned ? <PinOff className="text-warning" /> : <Pin />}
        </Button>
      </Tooltip>
      {canRemove && (
        <ConfirmDialog
          title="Remove this note?"
          description="It disappears from the patient's file; the audit log keeps a copy."
          confirmLabel="Remove note"
          destructive
          onConfirm={() => remove.execute(noteId)}
        >
          <Button variant="ghost" size="icon-sm" disabled={remove.pending} aria-label="Remove note">
            <Trash />
          </Button>
        </ConfirmDialog>
      )}
    </div>
  );
}
