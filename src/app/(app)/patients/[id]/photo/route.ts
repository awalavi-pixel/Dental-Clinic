import { z } from "zod";
import { UserError } from "@/lib/action-result";
import { requirePermission } from "@/server/auth";
import { storedFileResponse } from "@/server/files";
import { getPatientPhotoKey } from "@/server/services/patients";

/** The patient's profile photo, for staff who can see the patient file. */
export async function GET(_request: Request, { params }: RouteContext<"/patients/[id]/photo">) {
  try {
    await requirePermission("patients.view");
  } catch (error) {
    return new Response((error as Error).message, { status: 403 });
  }
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Photo not found", { status: 404 });
  const key = await getPatientPhotoKey(id);
  if (!key) return new Response("Photo not found", { status: 404 });
  try {
    return await storedFileResponse({ key, type: "image/webp", name: "photo.webp" });
  } catch (error) {
    if (error instanceof UserError) return new Response(error.message, { status: 503 });
    throw error;
  }
}
