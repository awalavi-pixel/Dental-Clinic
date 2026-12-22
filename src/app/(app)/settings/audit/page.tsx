import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ScrollText, X } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { auditNames, listAuditLog, listAuditStaff } from "@/server/services/audit";
import { getPatientLabel } from "@/server/services/patients";
import { EmptyState } from "@/components/empty-state";
import { NoAccess } from "@/components/no-access";
import { Pagination } from "@/components/pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { Card } from "@/components/ui/card";
import { ClearFilters, DateParam, SearchParamInput, SelectParam } from "@/components/url-filters";
import { AUDIT_AREA_KEYS, AUDIT_AREAS, AUDIT_KIND_KEYS, AUDIT_KINDS, auditHref, entityLabel, fieldName, formatChange, listChanges } from "@/lib/audit";
import { formatDateTime } from "@/lib/dates";
import { flatParams, readDate, readEnum, readPage, readParam, readUuid } from "@/lib/search-params";
import { SettingsHeader } from "../settings-header";

export const metadata: Metadata = { title: "Audit log" };

const PAGE_SIZE = 50;

type Context = Parameters<typeof formatChange>[2];
type Row = Awaited<ReturnType<typeof listAuditLog>>["rows"][number];

export default async function AuditPage({ searchParams }: PageProps<"/settings/audit">) {
  const user = await requireUser();
  if (!can(user, "audit.view")) return <NoAccess what="the audit log" />;
  const [sp, settings] = await Promise.all([searchParams, getSettings()]);
  const patientId = can(user, "patients.view") ? readUuid(sp, "patient") : undefined;
  const filters = {
    q: readParam(sp, "q"),
    staffId: readUuid(sp, "staff"),
    patientId,
    area: readEnum(sp, "area", AUDIT_AREA_KEYS),
    kind: readEnum(sp, "kind", AUDIT_KIND_KEYS),
    from: readDate(sp, "from"),
    to: readDate(sp, "to"),
  };
  const page = readPage(sp);
  const [{ rows, total }, people, names, patient] = await Promise.all([
    listAuditLog(filters, user.permissions, settings.timezone, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    listAuditStaff(),
    auditNames(),
    patientId ? getPatientLabel(patientId) : null,
  ]);
  const context: Context = { timeZone: settings.timezone, names };
  const filtered = Object.values(filters).some(Boolean);

  return (
    <>
      <SettingsHeader title="Audit log" description="Who changed what, who opened patient files, and who signed in. Entries cannot be edited or deleted." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchParamInput placeholder="Search names, numbers, amounts…" />
        <SelectParam name="staff" placeholder="Everyone" options={people.map((p) => ({ value: p.id, label: p.fullName }))} />
        <SelectParam name="area" placeholder="All records" options={AUDIT_AREA_KEYS.map((a) => ({ value: a, label: AUDIT_AREAS[a] }))} className="sm:w-52" />
        <SelectParam name="kind" placeholder="Everything" options={AUDIT_KIND_KEYS.map((k) => ({ value: k, label: AUDIT_KINDS[k] }))} className="sm:w-52" />
        <DateParam name="from" label="From" />
        <DateParam name="to" label="To" />
        <ClearFilters keys={["q", "staff", "area", "kind", "from", "to", "patient"]} />
      </div>
      {patient && (
        <p className="mb-4 inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-[13px]">
          About {patient}
          <Link href="/settings/audit" aria-label="Show all patients" className="rounded p-0.5 text-muted-foreground hover:text-foreground">
            <X className="size-3.5" />
          </Link>
        </p>
      )}
      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState icon={ScrollText} title={filtered ? "Nothing matches these filters" : "Nothing recorded yet"} description={filtered ? "Try a longer period or fewer filters." : undefined} />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH className="max-md:hidden">When</TH>
                  <TH className="max-md:hidden">Who</TH>
                  <TH className="max-md:pl-5">What</TH>
                  <TH className="max-md:hidden">IP address</TH>
                </tr>
              </THead>
              <TBody>
                {rows.map((row) => (
                  <TR key={row.id}>
                    <TD className="whitespace-nowrap align-top tabular-nums text-muted-foreground max-md:hidden">{formatDateTime(row.at, settings.timezone)}</TD>
                    <TD className="whitespace-nowrap align-top font-medium max-md:hidden">{row.staffName}</TD>
                    <TD className="align-top max-md:pl-5 md:min-w-80">
                      {/* On a phone, who and when go under each other in one column, so nothing has to be scrolled sideways. */}
                      <span className="mb-0.5 block text-xs text-muted-foreground md:hidden">
                        {row.staffName} · {formatDateTime(row.at, settings.timezone)}
                      </span>
                      <Entry row={row} context={context} />
                    </TD>
                    <TD className="whitespace-nowrap align-top font-mono text-xs text-muted-foreground max-md:hidden">{row.ipAddress ?? "—"}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={PAGE_SIZE} total={total} params={flatParams(sp)} basePath="/settings/audit" />
          </>
        )}
      </Card>
    </>
  );
}

function Entry({ row, context }: { row: Row; context: Context }) {
  // The reader's role does not include these records: only that something happened is shown.
  if (row.summary === null) {
    return <span className="text-muted-foreground">{entityLabel(row.entityType)}: your role does not include the details.</span>;
  }
  // A sign-in is about the person already named in the row.
  const href = row.action.startsWith("auth.") ? null : auditHref(row);
  const changes = listChanges(row.changes);
  return (
    <>
      <span className="break-words">{row.summary}</span>
      {href && (
        <Link href={href} className="ml-2 whitespace-nowrap text-[13px] text-brand hover:underline">
          Open
        </Link>
      )}
      {changes.length > 0 && (
        <details className="mt-1">
          <summary className="w-fit cursor-pointer select-none text-xs text-muted-foreground hover:text-foreground">Details</summary>
          <dl className="mt-2 space-y-1.5 rounded-lg border border-border bg-subtle/60 px-3 py-2.5 text-[13px]">
            {changes.map((c) => (
              <div key={c.field} className="grid gap-x-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
                <dt className="text-muted-foreground">{fieldName(c.field)}</dt>
                <dd className="whitespace-pre-wrap break-words">
                  {"from" in c && (
                    <>
                      <span className="text-muted-foreground">{formatChange(c.field, c.from, context)}</span>
                      <ArrowRight className="mx-1.5 inline size-3.5 text-muted-foreground" aria-label="changed to" />
                    </>
                  )}
                  {formatChange(c.field, c.to, context)}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </>
  );
}
