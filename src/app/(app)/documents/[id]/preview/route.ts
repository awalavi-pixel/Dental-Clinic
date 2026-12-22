import { UserError } from "@/lib/action-result";
import { storedFileResponse } from "@/server/files";
import { loadDocument } from "../load-document";

/**
 * The small preview of a document image. Previews appear in the patient file, whose opening is in the
 * access log, and in the gallery, which shows only photos approved for public display. Opening the
 * document itself is logged by its own route.
 */
export async function GET(_request: Request, { params }: RouteContext<"/documents/[id]/preview">) {
  const document = await loadDocument((await params).id);
  if ("refusal" in document) return document.refusal;
  const { file } = document;
  if (!file.previewKey) return new Response("Preview not found", { status: 404 });
  try {
    return await storedFileResponse({ key: file.previewKey, type: "image/webp", name: `${file.title}.webp` });
  } catch (error) {
    if (error instanceof UserError) return new Response(error.message, { status: 503 });
    throw error;
  }
}
