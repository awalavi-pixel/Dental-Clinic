import { desc, eq, sql } from "drizzle-orm";
import { db, type DbOrTx } from "@/lib/db";
import { auditLogs, patients } from "@/lib/db/schema";
import { audit, type Actor } from "./audit";

/** Notes that somebody has a complete copy of `what`. */
export async function recordBackup(conn: DbOrTx, actor: Actor | null, what: string): Promise<void> {
  await audit(conn, actor, { action: "backup.export", entityType: "backup", summary: `Made a backup: ${what}` });
}

const isBackup = eq(auditLogs.entityType, "backup");

export async function lastBackup(): Promise<{ at: Date; by: string } | null> {
  const [last] = await db.select({ at: auditLogs.at, by: sql<string>`${auditLogs.staffName}` }).from(auditLogs).where(isBackup).orderBy(desc(auditLogs.at)).limit(1);
  return last ?? null;
}

/** When the last copy, or without one the first patient, is more than a week old. */
export async function overdueBackup(): Promise<{ last: Date | null } | null> {
  const last = (await lastBackup())?.at ?? null;
  const [{ overdue }] = await db
    .select({ overdue: sql<boolean | null>`coalesce(${last}::timestamptz, min(${patients.createdAt})) < now() - interval '7 days'` })
    .from(patients);
  return overdue ? { last } : null;
}
