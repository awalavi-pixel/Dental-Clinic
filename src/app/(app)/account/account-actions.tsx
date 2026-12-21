"use client";
import { LoaderCircle, LogOut } from "lucide-react";
import { useAction } from "@/components/form";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { signOutOtherDevices } from "@/server/actions/auth";

export function SignOutOthersButton() {
  const action = useAction(signOutOtherDevices);
  return (
    <ConfirmDialog
      title="Sign out other devices?"
      description="Every other browser and device signed in to your account is signed out. You stay signed in here."
      confirmLabel="Sign out others"
      onConfirm={() => action.execute()}
    >
      <Button variant="outline" disabled={action.pending}>
        {action.pending ? <LoaderCircle className="animate-spin" /> : <LogOut />} Sign out other devices
      </Button>
    </ConfirmDialog>
  );
}
