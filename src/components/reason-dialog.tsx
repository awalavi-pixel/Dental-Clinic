"use client";
import { useState } from "react";
import type { ActionResult } from "@/lib/action-result";
import { Button } from "./ui/button";
import { Textarea } from "./ui/input";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { Field, useAction } from "./form";

type ReasonProps = {
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  label?: string;
  destructive?: boolean;
  placeholder?: string;
  action: (reason: string) => Promise<ActionResult>;
};

/**
 * Confirms an action that needs a written note (a reason for voiding or cancelling, the outcome of a
 * follow-up); the note is passed to `action`. The child element opens it.
 */
export function ReasonDialog({ children, ...props }: ReasonProps & { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <ReasonDialogContent {...props} onClose={() => setOpen(false)} />
    </Dialog>
  );
}

/** The dialog itself, for a `<Dialog>` the caller controls (e.g. one opened from a menu item). */
export function ReasonDialogContent({ title, description, confirmLabel, label = "Reason", destructive = true, placeholder, action, onClose }: ReasonProps & { onClose: () => void }) {
  const [reason, setReason] = useState("");
  const run = useAction(action, {
    onSuccess: () => {
      onClose();
      setReason("");
    },
  });
  return (
    <DialogContent size="sm">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Field label={label} htmlFor="reason-text" required>
          <Textarea id="reason-text" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder} autoFocus />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button variant={destructive ? "destructive" : "brand"} disabled={!reason.trim() || run.pending} onClick={() => run.execute(reason.trim())}>
          {confirmLabel}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
