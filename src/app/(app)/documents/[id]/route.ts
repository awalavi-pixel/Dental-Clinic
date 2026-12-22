import { UserError } from "@/lib/action-result";
import { actorFor } from "@/server/auth";
import { storedFileResponse } from "@/server/files";
import { auditDocumentView } from "@/server/services/audit";
import { documentLabel } from "@/server/services/documents";
import { loadDocument } from "./load-document";

/** A patient document, shown in the browser. Each opening is written to the access log. */
export async function GET(_request: Request, { params }: RouteContext<"/documents/[id]">) {
  const { id } = await params;
  const document = await loadDocument(id);
  if ("refusal" in document) return document.refusal;
  const { user, file } = document;
  try {
    const response = await storedFileResponse(file);
    if (response.ok) await auditDocumentView(await actorFor(user), { id, patientId: file.patientId }, documentLabel(file));
    return response;
  } catch (error) {
    if (error instanceof UserError) return new Response(error.message, { status: 503 });
    throw error;
  }
}
