import { z } from "zod";
import { UserError } from "@/lib/action-result";
import { requirePermission } from "@/server/auth";
import { storedFileResponse } from "@/server/files";
import { getDocumentFile } from "@/server/services/documents";

/**
 * The small preview of a document image. Previews appear in the patient file, whose opening is in the
 * access log, and in the gallery, which shows only photos approved for public display. Opening the
 * document itself is logged by its own route.
 */
export async function GET(_request: Request, { params }: RouteContext<"/documents/[id]/preview">) {
  try {
    await requirePermission("documents.view");
  } catch (error) {
    return new Response((error as Error).message, { status: 403 });
  }
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Preview not found", { status: 404 });
  const file = await getDocumentFile(id);
  if (!file?.previewKey) return new Response("Preview not found", { status: 404 });
  try {
    return await storedFileResponse({ key: file.previewKey, type: "image/webp", name: `${file.title}.webp` });
  } catch (error) {
    if (error instanceof UserError) return new Response(error.message, { status: 503 });
    throw error;
  }
}
