import { formatDate } from "./dates";
import { isImage, type UploadType } from "./files";
import { formatTeeth, type ToothNotation } from "./teeth";

/** Mirrors the document_category database enum. */
export const DOCUMENT_CATEGORIES = ["xray", "report", "photo_before", "photo_after", "prescription", "consent", "other"] as const;

export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

/** What staff choose when uploading. Consent forms are not among them: they come in with their consent record. */
export const UPLOAD_CATEGORIES = ["xray", "report", "photo_before", "photo_after", "prescription", "other"] as const satisfies readonly DocumentCategory[];

/** Treatment photographs: the only documents that can be approved for the before-and-after gallery. */
export const PHOTO_CATEGORIES = ["photo_before", "photo_after"] as const satisfies readonly DocumentCategory[];

export function isPhotoCategory(category: string): boolean {
  return (PHOTO_CATEGORIES as readonly string[]).includes(category);
}

/** Treatment photos are shown in the gallery, so they must be images. Returns the problem, or null. */
export function fileProblem(category: DocumentCategory, type: UploadType): string | null {
  return isPhotoCategory(category) && !isImage(type) ? "Treatment photos must be images (JPEG, PNG or WebP). Choose another type for a PDF." : null;
}

/** Mirrors the consent_type database enum. */
export const CONSENT_TYPES = ["treatment", "marketing_photos", "data_processing"] as const;

export type ConsentType = (typeof CONSENT_TYPES)[number];

/** "21 Dec 2026 · Root Canal Treatment · Tooth 36", for choosing or naming the procedure a document belongs to. */
export function describeProcedure(p: { name: string; performedOn: string; teeth: string[] }, notation: ToothNotation): string {
  return [formatDate(p.performedOn), p.name, p.teeth.length ? `Tooth ${formatTeeth(p.teeth, notation)}` : null].filter(Boolean).join(" · ");
}
