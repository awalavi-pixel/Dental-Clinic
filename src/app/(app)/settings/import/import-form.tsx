"use client";
import { useState } from "react";
import Link from "@/components/link";
import { Alert } from "@/components/alert";
import { FileField, NO_STORAGE_NEEDED } from "@/components/file-field";
import { Field, Form, SubmitButton, useSubmit } from "@/components/form";
import { StatCard } from "@/components/stat-card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Input } from "@/components/ui/input";
import { formatDate } from "@/lib/dates";
import { formatNumber } from "@/lib/money";
import { IMPORT_COLUMNS, IMPORT_FIELDS, MAX_IMPORT_ROWS } from "@/lib/patient-import";
import { formatList } from "@/lib/utils";
import { checkPatientImport, importPatients } from "@/server/actions/patient-import";
import type { ListCheck } from "@/server/services/patient-import";

const headings = IMPORT_FIELDS.map((field) => IMPORT_COLUMNS[field]);
const howMany = (count: number, what: string) => `${formatNumber(count)} ${what}${count === 1 ? "" : "s"}`;
const patients = (count: number) => howMany(count, "patient");

/** Two steps on one page: the list is checked and shown as it was understood, and then imported. */
export function ImportForm({ today }: { today: string }) {
  const [list, setList] = useState<FormData | null>(null);
  const [check, setCheck] = useState<ListCheck | null>(null);
  const [anyway, setAnyway] = useState<ReadonlySet<number>>(new Set());
  const [imported, setImported] = useState<number | null>(null);
  const checking = useSubmit(checkPatientImport, { onSuccess: (result) => setCheck(result.data!) });
  const importing = useSubmit(importPatients, { onSuccess: (result) => setImported(result.data!.imported) });

  function startOver() {
    setCheck(null);
    setAnyway(new Set());
    setImported(null);
  }

  async function checkList(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("file") as File;
    // Kept in memory, so that the import reads what was checked even when the file is changed on the disk meanwhile.
    form.set("file", new File([await file.arrayBuffer()], file.name));
    startOver();
    setList(form);
    checking.submit(form);
  }

  function importList() {
    const form = new FormData();
    for (const [name, value] of list!) form.append(name, value);
    for (const row of anyway) form.append("anyway", String(row));
    importing.submit(form);
  }

  const ready = check ? check.accepted - check.known.total + anyway.size : 0;
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>The clinic&apos;s list</CardTitle>
            <CardDescription>
              Fill in the template, or use a list of your own with headings above the columns. {formatList(headings.filter((c) => c.needed).map((c) => c.heading))} are needed. Also read:{" "}
              {formatList(headings.filter((c) => !c.needed).map((c) => c.heading))}.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <Form onSubmit={checkList} onChange={startOver} className="grid gap-4 sm:grid-cols-2">
            <FileField
              id="import-file"
              name="file"
              label="File"
              what="lists"
              hint={`An Excel workbook (.xlsx) or a CSV file with up to ${formatNumber(MAX_IMPORT_ROWS)} patients.`}
              accept=".xlsx,.csv"
              storage={NO_STORAGE_NEEDED}
              error={checking.error("file")}
              required
            />
            <Field label="Registered on, where the list has no date" htmlFor="import-date" error={checking.error("registeredOn")} hint="The reports count them as new patients of this day." required>
              <Input id="import-date" name="registeredOn" type="date" max={today} defaultValue={today} required />
            </Field>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <SubmitButton pending={checking.pending} variant={check ? "outline" : "brand"}>
                Check the list
              </SubmitButton>
              {imported === null && <p className="text-xs text-muted-foreground">Nothing is saved yet.</p>}
            </div>
          </Form>
        </CardContent>
      </Card>

      {imported !== null && (
        <Alert
          variant="success"
          title={`${patients(imported)} ${imported === 1 ? "is" : "are"} registered`}
          action={
            <Button variant="outline" size="sm" asChild>
              <Link href="/patients">Open the patient list</Link>
            </Button>
          }
        />
      )}
      {check && (
        <>
          {imported === null && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <StatCard label="Can be imported" value={formatNumber(ready)} hint={`of ${howMany(check.accepted + check.refused.total, "row")}`} tone={ready ? "green" : undefined} />
                <StatCard label="Known already" value={formatNumber(check.known.total)} hint="Registered, or twice in the list" tone={check.known.total ? "amber" : undefined} />
                <StatCard label="With mistakes" value={formatNumber(check.refused.total)} hint="To correct in the file" tone={check.refused.total ? "red" : undefined} />
              </div>
              {check.otherSheets.length > 0 && (
                <Alert variant="warning" title={`Only the sheet “${check.sheet}” was read`}>
                  {formatList(check.otherSheets)} {check.otherSheets.length === 1 ? "holds a list" : "hold lists"} too. Save {check.otherSheets.length === 1 ? "it as a file of its own" : "each as a file of its own"} to import it.
                </Alert>
              )}
              <Columns check={check} registeredOn={String(list!.get("registeredOn"))} />
              {check.known.total > 0 && <KnownAlready known={check.known} anyway={anyway} onChange={setAnyway} />}
            </>
          )}
          {check.refused.total > 0 && <Refused refused={check.refused} />}
          {imported === null && (
            <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl border border-border bg-card px-5 py-3 shadow-card">
              <p className="min-w-0 text-[13px] text-muted-foreground">
                {ready > 0
                  ? "Everyone else in the list is left out. An import cannot be taken back in one step, so look through the tables first."
                  : check.accepted > 0
                    ? "There is nobody new to import."
                    : "Nobody can be imported before the mistakes are corrected."}
              </p>
              {ready > 0 && (
                <SubmitButton type="button" onClick={importList} pending={importing.pending} variant="brand">
                  Import {patients(ready)}
                </SubmitButton>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Columns({ check, registeredOn }: { check: ListCheck; registeredOn: string }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-4">
        <div>
          <CardTitle>How the columns were understood</CardTitle>
          <CardDescription>
            With the first entry of each. Check the order of day and month in dates.
            {check.undated > 0 && ` ${patients(check.undated)} without a registration date ${check.undated === 1 ? "gets" : "get"} ${formatDate(registeredOn)}.`}
            {!check.hasLastVisits && " There is no column “Last visit”, so the recall list will go by the day somebody was registered."}
          </CardDescription>
        </div>
      </CardHeader>
      <Table>
        <THead>
          <TR>
            <TH>In the list</TH>
            <TH>Becomes</TH>
            <TH className="w-1/2">First entry</TH>
          </TR>
        </THead>
        <TBody>
          {check.columns.map((c, i) => (
            <TR key={i}>
              <TD className="font-medium">{c.heading || <span className="text-muted-foreground">No heading</span>}</TD>
              <TD>{c.becomes ?? <span className="text-muted-foreground">Not imported</span>}</TD>
              <TD className="text-muted-foreground">
                {c.cell && <span className="line-clamp-2 break-words">{c.read && c.read !== c.cell ? `${c.cell} → ${c.read}` : c.cell}</span>}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Card>
  );
}

function KnownAlready({ known, anyway, onChange }: { known: ListCheck["known"]; anyway: ReadonlySet<number>; onChange: (rows: ReadonlySet<number>) => void }) {
  const toggle = (row: number) => {
    const rows = new Set(anyway);
    if (!rows.delete(row)) rows.add(row);
    onChange(rows);
  };
  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-4">
        <div>
          <CardTitle>Known already</CardTitle>
          <CardDescription>
            They have the same CNIC as somebody who is registered or stands further up in the list, or the same phone number and a name that sounds the same. They are left out, except those you tick: a brother may
            use the same number.
          </CardDescription>
        </div>
      </CardHeader>
      <Table>
        <THead>
          <TR>
            <TH>Row</TH>
            <TH>In the list</TH>
            <TH>Same as</TH>
            <TH>Import anyway</TH>
          </TR>
        </THead>
        <TBody>
          {known.rows.map(({ row, name, phone, same }) => (
            <TR key={row}>
              <TD className="tabular-nums text-muted-foreground">{row}</TD>
              <TD>
                <span className="font-medium">{name}</span>
                <span className="block text-xs text-muted-foreground">{phone}</span>
              </TD>
              <TD>
                {same.patient ? (
                  <Link href={`/patients/${same.patient.id}`} target="_blank" className="font-medium hover:text-brand">
                    {same.name}
                  </Link>
                ) : (
                  <span className="font-medium">{same.name}</span>
                )}
                <span className="block text-xs text-muted-foreground">
                  {same.patient ? same.patient.code : `Row ${same.row} of this list`} · {same.phone}
                </span>
              </TD>
              <TD>
                <Checkbox checked={anyway.has(row)} onChange={() => toggle(row)} aria-label={`Import ${name} in row ${row} anyway`} />
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <More shown={known.rows.length} total={known.total} />
    </Card>
  );
}

function Refused({ refused }: { refused: ListCheck["refused"] }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-4">
        <div>
          <CardTitle>With mistakes</CardTitle>
          <CardDescription>They are left out. Correct them in the file and import it again: whoever is registered by then is recognised.</CardDescription>
        </div>
      </CardHeader>
      <Table>
        <THead>
          <TR>
            <TH>Row</TH>
            <TH>Name</TH>
            <TH className="w-2/3">What to correct</TH>
          </TR>
        </THead>
        <TBody>
          {refused.rows.map(({ row, name, problems }) => (
            <TR key={row}>
              <TD className="tabular-nums text-muted-foreground">{row}</TD>
              <TD className="font-medium">{name || <span className="font-normal text-muted-foreground">No name</span>}</TD>
              <TD>
                {problems.map((problem) => (
                  <span key={problem} className="block break-words">
                    {problem}
                  </span>
                ))}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <More shown={refused.rows.length} total={refused.total} />
    </Card>
  );
}

function More({ shown, total }: { shown: number; total: number }) {
  if (total <= shown) return null;
  return <p className="border-t border-border px-5 py-3 text-[13px] text-muted-foreground">And {howMany(total - shown, "more row")}.</p>;
}
