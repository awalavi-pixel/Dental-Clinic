import { z } from "zod";
import { can, forPatient, requirePermission, type CurrentUser } from "@/server/auth";
import { getDocumentFile } from "@/server/services/documents";
import { RECORD_CLOSED } from "@/server/services/record-access";

type DocumentFile = NonNullable<Awaited<ReturnType<typeof getDocumentFile>>>;

/**
 * The document someone asks for, or the answer that refuses it. A document opens with the patient's record;
 * photos approved for public display open to everyone who may see documents, as the gallery shows them.
 */
export async function loadDocument(id: string): Promise<{ user: CurrentUser; file: DocumentFile } | { refusal: Response }> {
  const refuse = (message: string, status: number) => ({ refusal: new Response(message, { status }) });
  let user: CurrentUser;
  try {
    user = await requirePermission("documents.view");
  } catch (error) {
    return refuse((error as Error).message, 403);
  }
  const file = z.uuid().safeParse(id).success ? await getDocumentFile(id) : null;
  if (!file) return refuse("Document not found", 404);
  if (!file.approvedForMarketing && !can(await forPatient(user, file.patientId), "documents.view")) return refuse(RECORD_CLOSED, 403);
  return { user, file };
}
