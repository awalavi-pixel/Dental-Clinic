import type { Metadata } from "next";
import Link from "@/components/link";
import { AuthShell } from "@/components/auth-shell";
import { Alert } from "@/components/alert";
import { getSettings, requireUser } from "@/server/auth";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Change password" };

export default async function ChangePasswordPage() {
  const user = await requireUser({ allowPasswordChange: true });
  const settings = await getSettings();
  return (
    <AuthShell settings={settings}>
      <h1 className="text-2xl font-semibold tracking-tight">Change password</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">Signed in as {user.fullName}. Other devices will be signed out.</p>
      {user.mustChangePassword && (
        <Alert variant="warning" className="mt-5" title="Please choose a new password">
          Your account was set up with a temporary password. Choose your own before continuing.
        </Alert>
      )}
      <ChangePasswordForm />
      {!user.mustChangePassword && (
        <Link href="/" className="mt-6 inline-block text-[13px] text-muted-foreground hover:text-foreground">
          ← Back to the dashboard
        </Link>
      )}
    </AuthShell>
  );
}
