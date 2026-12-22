/**
 * Uploaded files (expense receipts, X-rays, reports). A file's type is recognised from its first bytes,
 * never from its name or the type the browser reports, so a renamed web page cannot pass as an image.
 */

/** Largest file accepted. The request limits in next.config.ts leave room above it for the form data. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const UPLOAD_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
} as const;

export type UploadType = keyof typeof UPLOAD_TYPES;

export const UPLOAD_TYPE_LABELS: Record<UploadType, string> = {
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/webp": "WebP",
  "application/pdf": "PDF",
};

/** For `<input type="file" accept>`. */
export const UPLOAD_ACCEPT = Object.keys(UPLOAD_TYPES).join(",");

/** For fields that take pictures only (a profile photo). */
export const IMAGE_ACCEPT = Object.keys(UPLOAD_TYPES).filter(isImage).join(",");

export const UPLOAD_TYPES_TEXT = "a JPEG, PNG or WebP image, or a PDF";
export const IMAGE_TYPES_TEXT = "a JPEG, PNG or WebP image";

export function startsWith(head: Uint8Array, bytes: number[], offset = 0): boolean {
  return bytes.every((byte, i) => head[offset + i] === byte);
}

export function detectUploadType(head: Uint8Array): UploadType | null {
  if (startsWith(head, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp"; // RIFF....WEBP
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf"; // %PDF-
  return null;
}

export function isImage(type: string): boolean {
  return type.startsWith("image/");
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} MB`;
}
