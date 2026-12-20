"use client";
import { CircleCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useAction } from "@/components/form";
import { completeTreatmentRecordAction } from "@/server/actions/clinical";

export function CompleteRecordButton({ recordId, name }: { recordId: string; name: string }) {
  const complete = useAction(completeTreatmentRecordAction);
  return (
    <ConfirmDialog
      title={`Mark ${name} as completed?`}
      description="The dental chart and any linked treatment plan are updated. Record any further work done today as a new treatment."
      confirmLabel="Mark completed"
      onConfirm={() => complete.execute(recordId)}
    >
      <Button variant="outline" size="xs" disabled={complete.pending}>
        <CircleCheck /> Mark completed
      </Button>
    </ConfirmDialog>
  );
}
