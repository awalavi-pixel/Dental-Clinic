import "server-only";
import { randomUUID } from "node:crypto";
import { detectUploadType, formatFileSize, IMAGE_TYPES_TEXT, isImage, MAX_UPLOAD_BYTES, UPLOAD_TYPES, UPLOAD_TYPES_TEXT, type UploadType } from "@/lib/files";
import { putFile, readFile } from "./storage";

export type Upload = { bytes: Uint8Array; type: UploadType; name: string; size: number };

export type UploadResult = { ok: true; upload: Upload | null } | { ok: false; error: string };

/** The name as shown to staff: without folders or control characters. */
export function displayName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return clean.slice(-120) || "file";
}

/** The file chosen in a form field, or only a picture for fields that take nothing else. `upload` is null when no file was chosen. */
export async function readUpload(entry: FormDataEntryValue | null, accept: "any" | "picture" = "any"): Promise<UploadResult> {
  if (!(entry instanceof File) || entry.size === 0) return { ok: true, upload: null };
  if (entry.size > MAX_UPLOAD_BYTES) return { ok: false, error: `This file is ${formatFileSize(entry.size)}. Files can be up to ${formatFileSize(MAX_UPLOAD_BYTES)}.` };
  const bytes = new Uint8Array(await entry.arrayBuffer());
  const type = detectUploadType(bytes);
  if (!type || (accept === "picture" && !isImage(type))) return { ok: false, error: `Choose ${accept === "picture" ? IMAGE_TYPES_TEXT : UPLOAD_TYPES_TEXT}.` };
  return { ok: true, upload: { bytes, type, name: displayName(entry.name), size: entry.size } };
}

/** Saves the bytes under a random name in `folder` and returns the storage key. Keys never contain names. */
export async function storeFile(folder: string, bytes: Uint8Array, type: UploadType): Promise<string> {
  const key = `${folder}/${randomUUID()}.${UPLOAD_TYPES[type]}`;
  await putFile(key, bytes, type);
  return key;
}

/** Streams a stored file to a signed-in user. It is shown in the browser and never cached. */
export async function storedFileResponse(file: { key: string; type: string; name: string }): Promise<Response> {
  const body = await readFile(file.key);
  if (!body) return new Response("This file is missing from storage.", { status: 404 });
  const fallback = file.name.replace(/[^\w.\- ]/g, "_");
  return new Response(body, {
    headers: {
      "Content-Type": file.type,
      "Content-Disposition": `inline; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
