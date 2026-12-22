"use client";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { NO_STORAGE_NEEDED, FileField } from "@/components/file-field";
import { Form, FormSection, SubmitButton, useAction, useActionForm } from "@/components/form";
import { Logo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { IMAGE_ACCEPT } from "@/lib/files";
import { removeLogoAction, saveLogoAction } from "@/server/actions/settings";

export function LogoForm({ logo, clinicName }: { logo: string | null; clinicName: string }) {
  const form = useActionForm(saveLogoAction);
  const remove = useAction(removeLogoAction);
  return (
    <Form noValidate onSubmit={form.onSubmit} className="rounded-xl border border-border bg-card p-5 shadow-card sm:p-6">
      <FormSection title="Logo" description="In the sidebar, on the sign-in screen and at the top of invoices, receipts, prescriptions and reports.">
        <div className="flex items-center rounded-lg border border-border bg-subtle/60 px-4 py-3 sm:col-span-2">
          <Logo name={clinicName} src={logo} />
        </div>
        <FileField
          id="logo"
          name="logo"
          label={logo ? "Replace the logo" : "Upload a logo"}
          what="logos"
          hint="PNG with a transparent or white background looks best. Without a logo the tooth mark is used."
          error={form.error("logo")}
          storage={NO_STORAGE_NEEDED}
          accept={IMAGE_ACCEPT}
          className="sm:col-span-2"
        />
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <SubmitButton pending={form.pending} variant="brand">
            Save logo
          </SubmitButton>
          {logo && (
            <ConfirmDialog
              title="Remove the logo?"
              description="The tooth mark is shown instead, also on documents printed from now on."
              confirmLabel="Remove logo"
              destructive
              onConfirm={() => remove.execute()}
            >
              <Button type="button" variant="outline" disabled={remove.pending}>
                Remove logo
              </Button>
            </ConfirmDialog>
          )}
        </div>
      </FormSection>
    </Form>
  );
}
