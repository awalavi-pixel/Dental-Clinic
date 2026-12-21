"use client";
import { useState } from "react";
import type { ActionResult } from "@/lib/action-result";
import { Button } from "./ui/button";
import { Textarea } from "./ui/input";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { Field, useAction } from "./form";

/** Confirms an action that must be justified (voiding, cancelling); the reason is passed to `action`. */
export function ReasonDialog({
  title,
  description,
  confirmLabel,
  placeholder,
  action,
  children,
}: {
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  placeholder?: string;
  action: (reason: string) => Promise<ActionResult>;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const run = useAction(action, {
    onSuccess: () => {
      setOpen(false);
      setReason("");
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field label="Reason" htmlFor="reason-text" required>
            <Textarea id="reason-text" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder} autoFocus />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={!reason.trim() || run.pending} onClick={() => run.execute(reason.trim())}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
