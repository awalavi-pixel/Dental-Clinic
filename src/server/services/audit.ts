import { auditLogs } from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";

export type Actor = { id: string; name: string; ip?: string | null };

export type AuditEntry = {
  action: string;
  entityType: string;
  entityId?: string | null;
  patientId?: string | null;
  summary: string;
  changes?: unknown;
};

export async function audit(conn: DbOrTx, actor: Actor | null, entry: AuditEntry): Promise<void> {
  await conn.insert(auditLogs).values({
    staffId: actor?.id ?? null,
    staffName: actor?.name ?? "System",
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    patientId: entry.patientId ?? null,
    summary: entry.summary,
    changes: entry.changes ?? null,
    ipAddress: actor?.ip ?? null,
  });
}

/** Field-level before/after for the fields that actually changed. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>): Record<string, { from: unknown; to: unknown }> {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after)) {
    const a = before[key];
    const b = after[key];
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) changes[key] = { from: a ?? null, to: b ?? null };
  }
  return changes;
}
