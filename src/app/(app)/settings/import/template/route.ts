import { can, getCurrentUser } from "@/server/auth";
import { downloadResponse } from "@/server/exports/download";
import { patientTemplate } from "@/server/imports/patient-template";

/** The empty Excel list for the import of patients. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Please sign in to download the template.", { status: 401 });
  if (!can(user, "settings.manage")) return new Response("Your role does not include importing patients.", { status: 403 });
  return downloadResponse(await patientTemplate(), "xlsx", "patient-list");
}
