import { StickyNote } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import { listNotes } from "@/server/services/patients";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { formatDateTime } from "@/lib/dates";
import { NoteComposer, NoteActions } from "./notes-client";

export async function NotesTab({ patientId, user, timeZone }: { patientId: string; user: CurrentUser; timeZone: string }) {
  const notes = await listNotes(patientId);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card>
        {notes.length === 0 ? (
          <EmptyState icon={StickyNote} title="No notes yet" description="Notes are visible to clinic staff on this patient's file." />
        ) : (
          <ul className="divide-y divide-border">
            {notes.map((n) => (
              <li key={n.id} className="flex gap-3 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-wrap text-sm">{n.body}</p>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {n.author ?? "Staff"} · {formatDateTime(n.createdAt, timeZone)}
                  </p>
                </div>
                <NoteActions noteId={n.id} pinned={n.pinned} canRemove={can(user, "patients.edit")} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="h-fit">
        <CardContent className="pt-5">
          <NoteComposer patientId={patientId} />
        </CardContent>
      </Card>
    </div>
  );
}
