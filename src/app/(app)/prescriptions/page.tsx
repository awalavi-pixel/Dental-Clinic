import Link from "@/components/link";
import type { Metadata } from "next";
import { BookmarkPlus, Pencil, Pill, Plus } from "lucide-react";
import { can, requireUser, type CurrentUser } from "@/server/auth";
import { listPrescriptions, listTemplates, PRESCRIPTIONS_PAGE_SIZE } from "@/server/services/prescriptions";
import { listDentists } from "@/server/services/patients";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { LinkTabs } from "@/components/link-tabs";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { ClearFilters, DateParam, SearchParamInput, SelectParam } from "@/components/url-filters";
import { formatDate } from "@/lib/dates";
import { flatParams, readDate, readPage, readParam, readUuid, type SearchParams } from "@/lib/search-params";
import { pluralize } from "@/lib/utils";
import { DeleteTemplateButton } from "./prescription-actions";

export const metadata: Metadata = { title: "Prescriptions" };

export default async function PrescriptionsPage({ searchParams }: PageProps<"/prescriptions">) {
  const user = await requireUser();
  if (!can(user, "medical.view")) return <NoAccess what="prescriptions" />;
  const sp = await searchParams;
  const tab = readParam(sp, "tab") === "templates" ? "templates" : "issued";
  const canWrite = can(user, "prescriptions.write");

  return (
    <>
      <PageHeader
        title="Prescriptions"
        description={`Prescriptions issued ${can(user, "records.all") ? "by the clinic's dentists" : "to your patients"}, with printable copies.`}
        actions={
          canWrite && (
            <Button variant="brand" asChild>
              <Link href="/prescriptions/new">
                <Plus /> New prescription
              </Link>
            </Button>
          )
        }
      />
      <LinkTabs
        className="mb-6"
        active={tab}
        tabs={[
          { key: "issued", label: "Issued", href: "/prescriptions" },
          { key: "templates", label: "Templates", href: "/prescriptions?tab=templates" },
        ]}
      />
      {tab === "issued" ? <IssuedList sp={sp} user={user} /> : <TemplateList canWrite={canWrite} />}
    </>
  );
}

async function IssuedList({ sp, user }: { sp: SearchParams; user: CurrentUser }) {
  const page = readPage(sp);
  const [{ rows, total }, dentists] = await Promise.all([
    listPrescriptions({ q: readParam(sp, "q")?.slice(0, 100), dentistId: readUuid(sp, "dentist"), from: readDate(sp, "from"), to: readDate(sp, "to"), page }, user),
    listDentists(),
  ]);
  const filtered = ["q", "dentist", "from", "to"].some((k) => readParam(sp, k));

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-2 border-b border-border p-4 2xl:flex-row 2xl:items-center">
        <SearchParamInput placeholder="Patient, phone, Rx number or medicine" className="2xl:max-w-xs" />
        <div className="flex flex-wrap items-center gap-2">
          <SelectParam name="dentist" placeholder="All dentists" options={dentists.map((d) => ({ value: d.id, label: d.fullName }))} />
          <DateParam name="from" label="From" />
          <DateParam name="to" label="to" />
          <ClearFilters keys={["q", "dentist", "from", "to"]} />
        </div>
      </div>
      {rows.length === 0 ? (
        <EmptyState
          icon={Pill}
          title={filtered ? "No prescriptions match" : "No prescriptions yet"}
          description={filtered ? "Try another search or clear the filters." : "Prescriptions written from a patient's file or a visit appear here."}
        />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <TH>Prescription</TH>
                <TH>Patient</TH>
                <TH>Medicines</TH>
                <TH>Dentist</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD className="whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <Link href={`/prescriptions/${r.id}`} className="font-mono font-medium hover:text-brand">
                        {r.rxNumber}
                      </Link>
                      {r.cancelled && <Badge tone="red">Cancelled</Badge>}
                    </div>
                    <span className="block text-xs text-muted-foreground">{formatDate(r.issuedOn)}</span>
                  </TD>
                  <TD className="whitespace-nowrap">
                    <Link href={`/patients/${r.patientId}?tab=prescriptions`} className="font-medium hover:text-brand">
                      {r.patientName}
                    </Link>
                    <span className="block font-mono text-xs text-muted-foreground">{r.patientCode}</span>
                  </TD>
                  <TD className="min-w-56 max-w-md">
                    <span className={r.cancelled ? "text-muted-foreground line-through" : undefined}>{r.medicines ?? "Advice only"}</span>
                    {r.diagnosis && <span className="block truncate text-xs text-muted-foreground" title={r.diagnosis}>{r.diagnosis}</span>}
                  </TD>
                  <TD className="whitespace-nowrap text-muted-foreground">{r.dentistName}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination page={page} pageSize={PRESCRIPTIONS_PAGE_SIZE} total={total} params={flatParams(sp)} basePath="/prescriptions" />
        </>
      )}
    </Card>
  );
}

async function TemplateList({ canWrite }: { canWrite: boolean }) {
  const templates = await listTemplates();
  const create = canWrite && (
    <Button variant="outline" size="sm" asChild>
      <Link href="/prescriptions/templates/new">
        <BookmarkPlus /> New template
      </Link>
    </Button>
  );

  if (templates.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={BookmarkPlus}
          title="No templates"
          description="Save medicines and advice you prescribe often, such as after an extraction, and add them to a prescription in one step."
          action={create}
        />
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      {create && <div className="flex justify-end">{create}</div>}
      <Card className="overflow-hidden">
        <Table>
          <THead>
            <tr>
              <TH>Template</TH>
              <TH>Medicines</TH>
              <TH>Advice</TH>
              {canWrite && <TH />}
            </tr>
          </THead>
          <TBody>
            {templates.map((t) => (
              <TR key={t.id}>
                <TD className="whitespace-nowrap">
                  <span className="font-medium">{t.name}</span>
                  <span className="block text-xs text-muted-foreground">{t.items.length ? pluralize(t.items.length, "medicine") : "Advice only"}</span>
                </TD>
                <TD className="min-w-56 max-w-md">{t.items.map((i) => i.medicine).join(", ") || "—"}</TD>
                <TD className="min-w-48 max-w-sm">
                  <span className="line-clamp-2 text-muted-foreground">{t.advice ?? "—"}</span>
                </TD>
                {canWrite && (
                  <TD className="w-px whitespace-nowrap text-right">
                    <Button variant="ghost" size="icon-sm" asChild>
                      <Link href={`/prescriptions/templates/${t.id}`} aria-label={`Edit template ${t.name}`}>
                        <Pencil />
                      </Link>
                    </Button>
                    <DeleteTemplateButton id={t.id} name={t.name} />
                  </TD>
                )}
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
