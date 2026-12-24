import Link from "@/components/link";
import { PhoneCall } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ClearFilters, SearchParamInput, SelectParam } from "@/components/url-filters";
import { formatDate, formatRelative, monthsBetween } from "@/lib/dates";
import { commChannelLabels } from "@/lib/labels";
import { filteredHref, flatParams, readEnum, readPage, readParam, readUuid, type SearchParams } from "@/lib/search-params";
import { fillTemplate, internationalNumber, pluralize } from "@/lib/utils";
import { listRecall, RECALL_CONTACTS, RECALL_PAGE_SIZE, RECALL_REASONS, type RecallRow } from "@/server/services/recall";
import type { ClinicSettings } from "@/server/services/settings";
import type { FollowUpFormContext } from "./follow-up-actions";
import { RecallActions } from "./recall-actions";

/** Patients whom nobody is expecting although the clinic should see them, to be called or written to. */
export async function RecallList({
  sp,
  settings,
  context,
  canBook,
  canMarkInactive,
}: {
  sp: SearchParams;
  settings: ClinicSettings;
  context: FollowUpFormContext;
  canBook: boolean;
  canMarkInactive: boolean;
}) {
  const { today, dentists } = context;
  const page = readPage(sp);
  const { q, dentist, why, contact } = flatParams(sp);
  const { rows, total } = await listRecall(
    { why: readEnum(sp, "why", RECALL_REASONS), contact: readEnum(sp, "contact", RECALL_CONTACTS), q: readParam(sp, "q")?.slice(0, 100), dentistId: readUuid(sp, "dentist"), page },
    settings,
    today,
  );
  const absence = pluralize(settings.inactivePatientMonths, "month");

  return (
    <Card className="overflow-hidden">
      <p className="border-b border-border px-5 py-3.5 text-[13px] text-muted-foreground">
        Patients with agreed treatment left to do, or not seen for {absence}, who have nothing planned: no visit, no follow-up and no lab work.
      </p>
      <div className="flex flex-col gap-2 border-b border-border p-4 lg:flex-row lg:items-center">
        <SearchParamInput placeholder="Patient or phone" className="lg:max-w-xs" />
        <div className="flex flex-wrap items-center gap-2">
          <SelectParam
            name="why"
            placeholder="Any reason"
            options={[
              { value: "treatment", label: "Treatment not finished" },
              { value: "absent", label: `Not seen for ${absence}` },
            ]}
          />
          <SelectParam
            name="contact"
            placeholder="Contacted or not"
            options={[
              { value: "none", label: "Not contacted yet" },
              { value: "made", label: "Contacted" },
            ]}
          />
          <SelectParam name="dentist" placeholder="All dentists" options={dentists.map((d) => ({ value: d.id, label: d.fullName }))} />
          <ClearFilters keys={["q", "why", "contact", "dentist"]} />
        </div>
      </div>
      {rows.length === 0 ? (
        <EmptyState
          icon={PhoneCall}
          {...(q || why || contact || dentist
            ? { title: "No patients match here", description: "Try another search or clear the filters." }
            : { title: "Nobody to call back", description: `Everyone with treatment left to do has a visit booked or a follow-up, and everyone else was here within ${absence}.` })}
        />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <TH>Patient</TH>
                <TH>Reason</TH>
                <TH>Last visit</TH>
                <TH>Last contact</TH>
                <TH />
              </tr>
            </THead>
            <TBody>
              {rows.map((p) => {
                const message = fillTemplate(settings.whatsappRecallTemplate, { patient: p.fullName, clinic: settings.name, last_visit: p.lastVisitOn && formatDate(p.lastVisitOn), phone: settings.phone });
                return (
                  <TR key={p.id}>
                    <TD className="whitespace-nowrap">
                      <Link href={`/patients/${p.id}`} className="font-medium hover:text-brand">
                        {p.fullName}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        <span className="font-mono">{p.patientCode}</span> · {p.phone}
                      </span>
                    </TD>
                    <TD className="whitespace-nowrap">
                      {p.treatmentLeft && (
                        <Badge tone="amber" dot>
                          Treatment not finished
                        </Badge>
                      )}
                      {p.absent && <span className={p.treatmentLeft ? "mt-1 block text-xs text-muted-foreground" : undefined}>Not seen for {timeAway(p.lastSeen, today)}</span>}
                    </TD>
                    <TD className="whitespace-nowrap">
                      {p.lastVisitOn ? formatDate(p.lastVisitOn) : "None yet"}
                      <span className="block text-xs text-muted-foreground">{p.lastVisitOn ? p.lastDentist : `Registered ${formatDate(p.lastSeen)}`}</span>
                    </TD>
                    <TD className="min-w-40 max-w-64 text-muted-foreground">
                      <LastContact row={p} timeZone={settings.timezone} />
                    </TD>
                    <TD>
                      <RecallActions
                        patient={{ id: p.id, fullName: p.fullName, patientCode: p.patientCode, phone: p.phone }}
                        whatsapp={{ message, chatUrl: `https://wa.me/${internationalNumber(p.whatsapp ?? p.phone)}?text=${encodeURIComponent(message)}` }}
                        bookHref={canBook ? filteredHref("/appointments/new", { patient: p.id, dentist: p.dentistId ?? undefined }) : null}
                        canMarkInactive={canMarkInactive}
                        context={context}
                      />
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
          <Pagination page={page} pageSize={RECALL_PAGE_SIZE} total={total} params={flatParams(sp)} basePath="/follow-ups" />
        </>
      )}
    </Card>
  );
}

/** "14 months", and from two years on "2 years". */
function timeAway(lastSeen: string, today: string): string {
  const months = monthsBetween(lastSeen, today);
  return months < 24 ? pluralize(months, "month") : pluralize(Math.floor(months / 12), "year");
}

/** When the patient was last called or written to, and for a call what was said. */
function LastContact({ row, timeZone }: { row: RecallRow; timeZone: string }) {
  if (!row.contactedAt || !row.contactChannel) return "Not contacted";
  const detail = row.contactChannel === "phone" && row.contactNote ? row.contactNote : commChannelLabels[row.contactChannel];
  return (
    <>
      <span className="whitespace-nowrap">{formatRelative(row.contactedAt, timeZone)}</span>
      <span className="block truncate text-xs" title={detail}>
        {detail}
      </span>
    </>
  );
}
