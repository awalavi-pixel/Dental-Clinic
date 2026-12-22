"use client";
import { useState } from "react";
import { FileInput } from "./ui/input";
import { Field } from "./form";
import { formatFileSize, MAX_UPLOAD_BYTES, UPLOAD_ACCEPT } from "@/lib/files";
import type { StorageStatus } from "@/server/storage";

/** For files that do not go to the file storage: the clinic's logo is kept in the database, and a list of patients is only read. */
export const NO_STORAGE_NEEDED: StorageStatus = { ready: true, error: null };

/**
 * A file field for uploads to the clinic's private storage. Without storage it is disabled and says
 * why. An oversized file is refused here: the server would reject the whole request before reading
 * the form, so the other fields could not show their errors.
 */
export function FileField({
  id,
  name,
  label,
  what,
  hint,
  error,
  storage,
  required,
  accept = UPLOAD_ACCEPT,
  className,
}: {
  id: string;
  name: string;
  label: string;
  /** What is attached, in the plural, for the "not configured" message: "receipts". */
  what: string;
  hint: React.ReactNode;
  error?: string;
  storage: StorageStatus;
  required?: boolean;
  /** Which file types the picker offers; the server checks the file's content either way. */
  accept?: string;
  className?: string;
}) {
  const [sizeError, setSizeError] = useState<string | null>(null);
  const shown = sizeError ?? error;
  return (
    <Field label={label} htmlFor={id} required={required} error={shown} hint={storageProblem(storage, what) ?? hint} className={className}>
      <FileInput
        id={id}
        name={name}
        accept={accept}
        disabled={!storage.ready}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (file && file.size > MAX_UPLOAD_BYTES) {
            setSizeError(`This file is ${formatFileSize(file.size)}. Files can be up to ${formatFileSize(MAX_UPLOAD_BYTES)}.`);
            e.currentTarget.value = "";
          } else {
            setSizeError(null);
          }
        }}
      />
    </Field>
  );
}

function storageProblem(storage: StorageStatus, what: string): string | null {
  if (storage.error) return `${what.charAt(0).toUpperCase()}${what.slice(1)} cannot be attached: ${storage.error}`;
  if (!storage.ready) return `File storage is not configured, so ${what} cannot be attached. See the README (File storage).`;
  return null;
}
