import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { staff } from "@/lib/db/schema";
import { AuthShell } from "@/components/auth-shell";
import { Alert } from "@/components/alert";
import { getSettings } from "@/server/auth";
import { SetupForm } from "./setup-form";

export const metadata: Metadata = { title: "First-time setup" };

export default async function SetupPage() {
  const [{ owners }] = await db.select({ owners: sql<number>`count(*)::int` }).from(staff).where(eq(staff.role, "owner"));
  if (owners > 0) redirect("/login");
  const settings = await getSettings();
  return (
    <AuthShell settings={settings}>
      <h1 className="text-2xl font-semibold tracking-tight">Set up your clinic</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        Create the clinic owner&apos;s account. You can add dentists and staff afterwards.
      </p>
      {process.env.SETUP_TOKEN ? (
        <SetupForm />
      ) : (
        <Alert variant="warning" className="mt-6" title="Setup is locked">
          Set the <code className="font-mono">SETUP_TOKEN</code> environment variable on the server, restart the app, then enter that token here.
          This stops anyone else from claiming the owner account before you do.
        </Alert>
      )}
    </AuthShell>
  );
}
