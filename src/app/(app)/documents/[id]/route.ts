import { z } from "zod";
import { UserError } from "@/lib/action-result";
import { actorFor, requirePermission } from "@/server/auth";
import { storedFileResponse } from "@/server/files";
import { auditDocumentView } from "@/server/services/audit";
import { documentLabel, getDocumentFile } from "@/server/services/documents";

/** A patient document, shown in the browser. Each opening is written to the access log. */
export async function GET(_request: Request, { params }: RouteContext<"/documents/[id]">) {
  let user;
  try {
    user = await requirePermission("documents.view");
  } catch (error) {
    return new Response((error as Error).message, { status: 403 });
  }
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Document not found", { status: 404 });
  const file = await getDocumentFile(id);
  if (!file) return new Response("Document not found", { status: 404 });
  try {
    const response = await storedFileResponse(file);
    if (response.ok) await auditDocumentView(await actorFor(user), { id, patientId: file.patientId }, documentLabel(file));
    return response;
  } catch (error) {
    if (error instanceof UserError) return new Response(error.message, { status: 503 });
    throw error;
  }
}
