import Link from "@/components/link";
import type { Metadata } from "next";
import { FlaskConical, Plus } from "lucide-react";
import { can, getSettings, requireUser, type CurrentUser } from "@/server/auth";
import { LAB_PAGE_SIZE, LAB_VIEWS, labSummary, listLabOrders, type LabOrderRow, type LabView } from "@/server/services/lab";
import { listSupplierOptions } from "@/server/services/inventory";
import { listDentists } from "@/server/services/patients";
import type { ClinicSettings } from "@/server/services/settings";
import { EmptyState } from "@/components/empty-state";
import { LinkTabs } from "@/components/link-tabs";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { StatCard } from "@/components/stat-card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { ClearFilters, SearchParamInput, SelectParam } from "@/components/url-filters";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatClock, formatDate, today as todayIn, toZoned } from "@/lib/dates";
import { isLate, labStage, labWorkName } from "@/lib/lab";
import { filteredHref, flatParams, readEnum, readPage, readParam, readUuid } from "@/lib/search-params";
import type { ToothNotation } from "@/lib/teeth";
import { LabOrderActions } from "./lab-actions";
import { LabStatus } from "./lab-status";
import { labMessage } from "./message";

export const metadata: Metadata = { title: "Lab Work" };

const EMPTY: Record<LabView, { title: string; description: string }> = {
  attention: { title: "Nothing needs attention", description: "No work is late, and everyone whose work is back has a visit booked." },
  at_lab: { title: "Nothing is at a laboratory", description: "Orders appear here from the day the impression is sent." },
  back: { title: "Nothing is waiting to be fitted", description: "Work that came back from the laboratory appears here." },
  finished: { title: "No finished lab work yet", description: "Work that was fitted, and orders that were cancelled, are kept here." },
};

export default async function LabWorkPage({ searchParams }: PageProps<"/lab">) {
  const user = await requireUser();
  if (!can(user, "lab.manage")) return <NoAccess what="lab work" />;
  const [settings, sp] = await Promise.all([getSettings(), searchParams]);
  const day = { today: todayIn(settings.timezone), timeZone: settings.timezone };
  const view = readEnum(sp, "view", LAB_VIEWS) ?? "attention";
  const page = readPage(sp);
  const [{ rows, total }, summary, dentists, laboratories] = await Promise.all([
    listLabOrders({ view, q: readParam(sp, "q")?.slice(0, 100), supplierId: readUuid(sp, "laboratory"), dentistId: readUuid(sp, "dentist"), page }, user, day),
    labSummary(user, day),
    listDentists(),
    listSupplierOptions(),
  ]);
  const { q, laboratory, dentist } = flatParams(sp);
  const viewHref = (key: LabView) => filteredHref("/lab", { q, laboratory, dentist, view: key === "attention" ? undefined : key });

  return (
    <>
      <PageHeader
        title="Lab Work"
        description="Crowns, dentures and other work made by a dental laboratory, from the impression until it is fitted."
        actions={
          <Button variant="brand" asChild>
            <Link href="/lab/new">
              <Plus /> New lab order
            </Link>
          </Button>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="At the laboratory" value={String(summary.atLab)} />
        <StatCard label="Late" value={String(summary.late)} tone={summary.late ? "red" : undefined} hint="Should be back by now" />
        <StatCard label="Ready to fit" value={String(summary.back)} />
        <StatCard label="No visit booked" value={String(summary.toBook)} tone={summary.toBook ? "amber" : undefined} hint="Work is back, patient to be called" />
      </div>
      <LinkTabs
        className="mb-6"
        active={view}
        tabs={[
          { key: "attention", label: "Needs attention", href: viewHref("attention"), count: summary.late + summary.toBook },
          { key: "at_lab", label: "At the laboratory", href: viewHref("at_lab") },
          { key: "back", label: "Ready to fit", href: viewHref("back") },
          { key: "finished", label: "Finished", href: viewHref("finished") },
        ]}
      />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-border p-4 lg:flex-row lg:items-center">
          <SearchParamInput placeholder="Patient, phone or work" className="lg:max-w-xs" />
          <div className="flex flex-wrap items-center gap-2">
            <SelectParam name="laboratory" placeholder="All laboratories" options={laboratories.map((l) => ({ value: l.id, label: l.name }))} />
            <SelectParam name="dentist" placeholder="All dentists" options={dentists.map((d) => ({ value: d.id, label: d.fullName }))} />
            <ClearFilters keys={["q", "laboratory", "dentist"]} />
          </div>
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={FlaskConical} {...(q || laboratory || dentist ? { title: "No lab work matches here", description: "Look under the other tabs, try another search or clear the filters." } : EMPTY[view])} />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Patient</TH>
                  <TH>Work</TH>
                  <TH>Status</TH>
                  {view !== "finished" && <TH>Next visit</TH>}
                  <TH />
                </tr>
              </THead>
              <TBody>
                {rows.map((order) => (
                  <LabRow key={order.id} order={order} user={user} settings={settings} today={day.today} finished={view === "finished"} />
                ))}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={LAB_PAGE_SIZE} total={total} params={flatParams(sp)} basePath="/lab" />
          </>
        )}
      </Card>
    </>
  );
}

function LabRow({ order, user, settings, today, finished }: { order: LabOrderRow; user: CurrentUser; settings: ClinicSettings; today: string; finished: boolean }) {
  const stage = labStage(order);
  const name = labWorkName(order, settings.toothNumbering as ToothNotation);
  const visit = order.nextVisitAt && toZoned(order.nextVisitAt, settings.timezone);
  return (
    <TR>
      <TD className="whitespace-nowrap">
        <Link href={`/patients/${order.patientId}`} className="font-medium hover:text-brand">
          {order.patientName}
        </Link>
        <span className="block text-xs text-muted-foreground">
          <span className="font-mono">{order.patientCode}</span> · {order.phone}
        </span>
      </TD>
      <TD className="min-w-48 max-w-sm">
        <Link href={`/lab/${order.id}`} className="font-medium hover:text-brand">
          {name}
        </Link>
        <span className="block text-xs text-muted-foreground">
          {order.laboratory} · {order.dentistName}
        </span>
      </TD>
      <TD className={finished ? "min-w-48" : "whitespace-nowrap"}>
        <LabStatus order={order} today={today} timeZone={settings.timezone} />
        {isLate(order, today) && order.laboratoryPhone && (
          <a href={`tel:${order.laboratoryPhone}`} className="block text-xs text-muted-foreground hover:text-brand">
            Call the laboratory: {order.laboratoryPhone}
          </a>
        )}
      </TD>
      {!finished && (
        <TD className="whitespace-nowrap">
          {visit ? (
            <>
              <Link href={`/appointments/${order.nextVisitId}`} className="hover:text-brand">
                {formatDate(visit.date)}
              </Link>
              <span className="block text-xs text-muted-foreground">{stage === "at_lab" && visit.date < order.dueOn ? <span className="text-warning">Before the work is due</span> : formatClock(visit.time)}</span>
            </>
          ) : (
            <span className={stage === "back" ? "text-warning" : "text-muted-foreground"}>Not booked</span>
          )}
        </TD>
      )}
      <TD>
        <LabOrderActions
          order={{ id: order.id, name, stage, patientId: order.patientId, patientName: order.patientName, dentistId: order.dentistId }}
          whatsapp={visit ? null : labMessage(settings, { fullName: order.patientName, phone: order.phone, whatsapp: order.whatsapp }, order.work)}
          offerBooking={!visit && can(user, "appointments.manage")}
          today={today}
        />
      </TD>
    </TR>
  );
}
