import type { Metadata } from "next";
import Link from "@/components/link";
import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { staff } from "@/lib/db/schema";
import { AuthShell } from "@/components/auth-shell";
import { getCurrentUser, getSettings } from "@/server/auth";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  const [{ owners }] = await db.select({ owners: sql<number>`count(*)::int` }).from(staff).where(eq(staff.role, "owner"));
  const settings = await getSettings();
  const { next } = await searchParams;
  return (
    <AuthShell settings={settings}>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">Sign in to the clinic management system.</p>
      {owners === 0 ? (
        <div className="mt-8 rounded-xl border border-border bg-card p-5 text-sm">
          <p className="font-medium">This system hasn&apos;t been set up yet.</p>
          <p className="mt-1 text-muted-foreground">Create the clinic owner&apos;s account to get started.</p>
          <Link href="/setup" className="mt-4 inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover">
            Start setup
          </Link>
        </div>
      ) : (
        <LoginForm next={next} />
      )}
      <p className="mt-10 text-xs text-muted-foreground">
        Patient information is confidential. Access is logged and restricted to authorised clinic staff.
      </p>
    </AuthShell>
  );
}
