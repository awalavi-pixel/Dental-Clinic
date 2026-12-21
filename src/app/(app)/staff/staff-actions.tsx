"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Copy, KeyRound, LoaderCircle, LogIn, LogOut } from "lucide-react";
import { useAction } from "@/components/form";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { resetStaffPasswordAction, setStaffLoginAction } from "@/server/actions/staff";

/** Shows a newly issued temporary password once; it is not stored in clear and cannot be shown again. */
export function TemporaryPasswordDialog({ name, email, password, onClose }: { name: string; email: string; password: string; onClose: () => void }) {
  const copy = () =>
    navigator.clipboard.writeText(password).then(
      () => toast.success("Password copied."),
      () => toast.error("Could not copy. Select the password and copy it instead."),
    );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Temporary password for {name}</DialogTitle>
          <DialogDescription>Shown only this once. Give it to them in person.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div>
            <p className="text-xs text-muted-foreground">Sign-in email</p>
            <p className="mt-0.5 text-sm font-medium break-all">{email}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Temporary password</p>
            <div className="mt-1 flex items-center gap-2">
              <code data-testid="temporary-password" className="flex-1 select-all rounded-lg border border-border bg-subtle px-3 py-2 font-mono text-lg tracking-wider">
                {password}
              </code>
              <Button variant="outline" size="icon" onClick={copy} aria-label="Copy password">
                <Copy />
              </Button>
            </div>
          </div>
          <p className="text-[13px] text-muted-foreground">They will be asked to choose their own password when they first sign in.</p>
        </DialogBody>
        <DialogFooter>
          <Button variant="brand" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Sign-in controls on a staff profile: turn sign-in on or off, and reset the password. */
export function SignInControls({
  id,
  name,
  email,
  loginEnabled,
  inactive,
  self,
}: {
  id: string;
  name: string;
  email: string | null;
  loginEnabled: boolean;
  inactive: boolean;
  self: boolean;
}) {
  const [issued, setIssued] = useState<string | null>(null);
  const onIssued = { onSuccess: (r: { data?: { temporaryPassword: string | null } }) => setIssued(r.data?.temporaryPassword ?? null) };
  const login = useAction(setStaffLoginAction, onIssued);
  const reset = useAction(resetStaffPasswordAction, onIssued);
  const pending = login.pending || reset.pending;

  if (self) {
    return <p className="text-[13px] text-muted-foreground">This is your own account. Change your password from My account.</p>;
  }

  return (
    <div className="flex flex-wrap gap-2">
      {loginEnabled ? (
        <>
          <ConfirmDialog
            title={`Reset ${name}'s password?`}
            description="A new temporary password replaces the current one. They are signed out on every device and choose a new password when they next sign in."
            confirmLabel="Reset password"
            onConfirm={() => reset.execute(id)}
          >
            <Button variant="outline" disabled={pending}>
              {reset.pending ? <LoaderCircle className="animate-spin" /> : <KeyRound />} Reset password
            </Button>
          </ConfirmDialog>
          <ConfirmDialog
            title={`Turn off sign-in for ${name}?`}
            description="They are signed out on every device and cannot sign in until sign-in is turned back on. Their records and history stay."
            confirmLabel="Turn off sign-in"
            destructive
            onConfirm={() => login.execute(id, false)}
          >
            <Button variant="outline" disabled={pending}>
              {login.pending ? <LoaderCircle className="animate-spin" /> : <LogOut />} Turn off sign-in
            </Button>
          </ConfirmDialog>
        </>
      ) : (
        <ConfirmDialog
          title={`Let ${name} sign in?`}
          description={`They sign in with ${email} and a temporary password, shown to you once on the next screen.`}
          confirmLabel="Turn on sign-in"
          onConfirm={() => login.execute(id, true)}
        >
          <Button variant="outline" disabled={pending || !email || inactive}>
            {login.pending ? <LoaderCircle className="animate-spin" /> : <LogIn />} Turn on sign-in
          </Button>
        </ConfirmDialog>
      )}
      {issued && email && <TemporaryPasswordDialog name={name} email={email} password={issued} onClose={() => setIssued(null)} />}
    </div>
  );
}
