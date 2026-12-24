import Link from "@/components/link";
import type { Metadata } from "next";
import { FileUp, GitMerge, Plus, SearchX, Users } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { listDentists, listPatients, PATIENTS_PAGE_SIZE, type PatientListFilters } from "@/server/services/patients";
import { listTreatmentOptions } from "@/server/services/treatments";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/avatar";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { SortableTH, Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { ClearFilters, DateParam, SearchParamInput, SelectParam } from "@/components/url-filters";
import { addMonths, formatDate, formatTime, today, toZoned } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { genderLabels, patientCategoryLabels } from "@/lib/labels";
import { flatParams, readDate, readEnum, readPage, readParam, readUuid } from "@/lib/search-params";

export const metadata: Metadata = { title: "Patients" };

const FILTER_KEYS = ["q", "status", "dentist", "treatment", "balance", "category", "regFrom", "regTo", "lastFrom", "lastTo"];

export default async function PatientsPage({ searchParams }: PageProps<"/patients">) {
  const user = await requireUser();
  if (!can(user, "patients.view")) return <NoAccess what="patient records" />;
  const settings = await getSettings();
  const sp = await searchParams;
  const medical = can(user, "medical.view");
  const billing = can(user, "billing.view");
  const filters: PatientListFilters = {
    q: readParam(sp, "q")?.slice(0, 100),
    status: readEnum(sp, "status", ["active", "inactive", "archived"] as const),
    dentist: readUuid(sp, "dentist"),
    treatment: medical ? readUuid(sp, "treatment") : undefined,
    balance: billing ? readEnum(sp, "balance", ["outstanding", "clear"] as const) : undefined,
    category: readEnum(sp, "category", Object.keys(patientCategoryLabels)),
    regFrom: readDate(sp, "regFrom"),
    regTo: readDate(sp, "regTo"),
    lastFrom: readDate(sp, "lastFrom"),
    lastTo: readDate(sp, "lastTo"),
    sort: readEnum(sp, "sort", billing ? (["name", "registered", "lastVisit", "balance"] as const) : (["name", "registered", "lastVisit"] as const)),
    dir: readEnum(sp, "dir", ["asc", "desc"] as const),
    page: readPage(sp),
  };
  const now = today(settings.timezone);
  const [{ rows, total, page }, dentists, treatmentOptions] = await Promise.all([
    listPatients(filters, { id: user.id, permissions: user.permissions, today: now, timeZone: settings.timezone, inactiveSince: addMonths(now, -settings.inactivePatientMonths) }),
    listDentists(),
    listTreatmentOptions(),
  ]);
  const params = flatParams(sp);
  const filtered = FILTER_KEYS.some((k) => params[k]);

  return (
    <>
      <PageHeader
        title="Patients"
        description={filters.status === "archived" ? "Archived patient records" : "Search, filter and open patient files."}
        actions={
          <>
            {can(user, "patients.merge") && (
              <Button variant="outline" asChild>
                <Link href="/patients/merge">
                  <GitMerge /> Merge duplicates
                </Link>
              </Button>
            )}
            {can(user, "patients.create") && (
              <Button variant="brand" asChild>
                <Link href="/patients/new">
                  <Plus /> Register patient
                </Link>
              </Button>
            )}
          </>
        }
      />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border p-4">
          <SearchParamInput placeholder="Name, ID, phone, CNIC, invoice no., treatment, “age 35”, “December 2026”…" className="sm:max-w-2xl" />
          <div className="flex flex-wrap items-center gap-2">
            <SelectParam
              name="status"
              placeholder="Active & inactive"
              options={[
                { value: "active", label: "Active" },
                { value: "inactive", label: `Inactive (or not seen for ${settings.inactivePatientMonths} months)` },
                { value: "archived", label: "Archived" },
              ]}
              className="sm:w-48"
            />
            <SelectParam name="dentist" placeholder="Any dentist" options={dentists.map((d) => ({ value: d.id, label: d.fullName }))} className="sm:w-44" />
            {medical && <SelectParam name="treatment" placeholder="Any treatment" options={treatmentOptions.map((t) => ({ value: t.id, label: t.name }))} className="sm:w-48" />}
            {billing && (
              <SelectParam
                name="balance"
                placeholder="Any balance"
                options={[
                  { value: "outstanding", label: "Has outstanding balance" },
                  { value: "clear", label: "No balance due" },
                ]}
                className="sm:w-48"
              />
            )}
            <SelectParam
              name="category"
              placeholder="Any category"
              options={Object.entries(patientCategoryLabels).map(([value, label]) => ({ value, label }))}
              className="sm:w-40"
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <DateParam name="regFrom" label="Registered from" />
              <DateParam name="regTo" label="to" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <DateParam name="lastFrom" label="Last visit from" />
              <DateParam name="lastTo" label="to" />
            </div>
            <ClearFilters keys={FILTER_KEYS} />
          </div>
        </div>

        {rows.length === 0 ? (
          filtered ? (
            <EmptyState icon={SearchX} title="No patients match" description="Try a shorter search, a different spelling or fewer filters." />
          ) : (
            <EmptyState
              icon={Users}
              title="No patients registered yet"
              description="Registered patients appear here with their visits, balances and next appointments."
              action={
                can(user, "patients.create") && (
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="brand" asChild>
                      <Link href="/patients/new">
                        <Plus /> Register the first patient
                      </Link>
                    </Button>
                    {can(user, "settings.manage") && (
                      <Button variant="outline" asChild>
                        <Link href="/settings/import">
                          <FileUp /> Import an existing list
                        </Link>
                      </Button>
                    )}
                  </div>
                )
              }
            />
          )
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <SortableTH label="Patient" sortKey="name" params={params} basePath="/patients" />
                  <TH>Phone</TH>
                  <SortableTH label="Last visit" sortKey="lastVisit" params={params} basePath="/patients" />
                  <TH>Next appointment</TH>
                  <TH>Dentist</TH>
                  {billing && <SortableTH label="Balance" sortKey="balance" params={params} basePath="/patients" className="text-right [&_a]:justify-end" />}
                  <SortableTH label="Registered" sortKey="registered" params={params} basePath="/patients" />
                </tr>
              </THead>
              <TBody>
                {rows.map((p) => {
                  const balance = money(p.balance);
                  return (
                    <TR key={p.id}>
                      <TD>
                        <Link href={`/patients/${p.id}`} className="flex items-center gap-3">
                          <Avatar name={p.fullName} size="sm" />
                          <span className="min-w-0">
                            <span className="flex items-center gap-2">
                              <span className="truncate font-medium group-hover:text-brand">{p.fullName}</span>
                              {p.category === "vip" && <Badge tone="amber">VIP</Badge>}
                              {p.status === "inactive" && <Badge>Inactive</Badge>}
                              {p.deletedAt && <Badge tone="red">Archived</Badge>}
                            </span>
                            <span className="block whitespace-nowrap text-xs text-muted-foreground">
                              <span className="font-mono">{p.patientCode}</span>
                              {[p.age !== null && `${p.age} yrs`, p.gender && genderLabels[p.gender]].filter(Boolean).map((detail) => ` · ${detail}`)}
                            </span>
                          </span>
                        </Link>
                      </TD>
                      <TD className="whitespace-nowrap tabular-nums">{p.phone}</TD>
                      <TD className="whitespace-nowrap">{p.lastVisit ? formatDate(p.lastVisit) : <span className="text-muted-foreground">Never</span>}</TD>
                      <TD className="whitespace-nowrap">
                        {p.nextAppointment ? (
                          <>
                            {formatDate(toZoned(p.nextAppointment, settings.timezone).date)}
                            <span className="block text-xs text-muted-foreground">{formatTime(p.nextAppointment, settings.timezone)}</span>
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TD>
                      <TD className="text-muted-foreground">{p.dentistName ?? "—"}</TD>
                      {billing && (
                        <TD className={`whitespace-nowrap text-right tabular-nums ${balance.gt(0) ? "font-medium text-danger" : "text-muted-foreground"}`}>
                          {formatMoney(balance, settings.currency)}
                        </TD>
                      )}
                      <TD className="whitespace-nowrap text-muted-foreground">{formatDate(p.registrationDate)}</TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={PATIENTS_PAGE_SIZE} total={total} params={params} basePath="/patients" />
          </>
        )}
      </Card>
    </>
  );
}
