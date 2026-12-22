"use client";
import Link from "next/link";
import { useState } from "react";
import { Archive, ArchiveRestore, Ellipsis, FlaskConical, GitMerge, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { Field, Form, SubmitButton, useAction, useActionForm } from "@/components/form";
import { archivePatientAction, restorePatientAction } from "@/server/actions/patients";

export function PatientMenu({
  patientId,
  patientName,
  archived,
  merged,
  canOrderLabWork,
  canDelete,
  canMerge,
}: {
  patientId: string;
  patientName: string;
  archived: boolean;
  merged: boolean;
  canOrderLabWork: boolean;
  canDelete: boolean;
  canMerge: boolean;
}) {
  const [archiveOpen, setArchiveOpen] = useState(false);
  const restore = useAction(restorePatientAction);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon-sm" aria-label="More actions">
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {canOrderLabWork && !archived && (
            <DropdownMenuItem asChild>
              <Link href={`/lab/new?patient=${patientId}`}>
                <FlaskConical /> Order lab work
              </Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem asChild>
            <Link href={`/patients/${patientId}/print`} target="_blank" prefetch={false}>
              <Printer /> Print patient file
            </Link>
          </DropdownMenuItem>
          {canMerge && !archived && (
            <DropdownMenuItem asChild>
              <Link href={`/patients/merge?primary=${patientId}`}>
                <GitMerge /> Merge a duplicate into this file
              </Link>
            </DropdownMenuItem>
          )}
          {canDelete && !merged && (
            <>
              <DropdownMenuSeparator />
              {archived ? (
                <DropdownMenuItem disabled={restore.pending} onSelect={() => restore.execute(patientId)}>
                  <ArchiveRestore /> Restore patient
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem destructive onSelect={() => setArchiveOpen(true)}>
                  <Archive /> Archive patient
                </DropdownMenuItem>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent size="sm">
          <ArchiveForm patientId={patientId} patientName={patientName} onCancel={() => setArchiveOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

// Rendered inside DialogContent, which unmounts on close: each opening starts empty, without old errors. Archiving redirects to the archived list.
function ArchiveForm({ patientId, patientName, onCancel }: { patientId: string; patientName: string; onCancel: () => void }) {
  const archive = useActionForm(archivePatientAction.bind(null, patientId));
  return (
    <Form onSubmit={archive.onSubmit}>
      <DialogHeader>
        <DialogTitle>Archive {patientName}?</DialogTitle>
        <DialogDescription>
          The file is hidden from searches and lists but nothing is deleted — visits, invoices and payments stay in the records and reports. It can be
          restored at any time.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Field label="Reason" htmlFor="archive-reason" required error={archive.error("reason")}>
          <Textarea id="archive-reason" name="reason" rows={3} placeholder="e.g. Duplicate registration, moved abroad" autoFocus />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <SubmitButton variant="destructive" pending={archive.pending}>
          Archive patient
        </SubmitButton>
      </DialogFooter>
    </Form>
  );
}
