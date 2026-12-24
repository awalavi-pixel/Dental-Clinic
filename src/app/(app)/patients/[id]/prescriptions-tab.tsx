import Link from "@/components/link";
import { Pill, Plus } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import { listPatientPrescriptions } from "@/server/services/prescriptions";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { formatDate } from "@/lib/dates";

export async function PrescriptionsTab({ patientId, user, active }: { patientId: string; user: CurrentUser; active: boolean }) {
  const prescriptions = await listPatientPrescriptions(patientId);
  const create =
    active && can(user, "prescriptions.write") ? (
      <Button variant="outline" size="sm" asChild>
        <Link href={`/prescriptions/new?patient=${patientId}`}>
          <Plus /> New prescription
        </Link>
      </Button>
    ) : null;

  if (prescriptions.length === 0) {
    return (
      <Card>
        <EmptyState icon={Pill} title="No prescriptions" description="Prescriptions written for this patient appear here with a printable copy." action={create} />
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
              <TH>Prescription</TH>
              <TH>Medicines</TH>
              <TH>Dentist</TH>
              <TH />
            </tr>
          </THead>
          <TBody>
            {prescriptions.map((r) => (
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
                <TD className="min-w-56 max-w-md">
                  <span className={r.cancelled ? "text-muted-foreground line-through" : undefined}>{r.medicines ?? "Advice only"}</span>
                  {r.diagnosis && <span className="block truncate text-xs text-muted-foreground" title={r.diagnosis}>{r.diagnosis}</span>}
                </TD>
                <TD className="whitespace-nowrap text-muted-foreground">{r.dentistName}</TD>
                <TD className="w-px whitespace-nowrap text-right">
                  <Button variant="ghost" size="sm" asChild>
                    <a href={`/prescriptions/${r.id}/pdf`} target="_blank" rel="noreferrer">
                      PDF
                    </a>
                  </Button>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
