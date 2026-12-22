/**
 * Smaller copies of uploaded images, made with sharp. The uploaded file itself is always stored as it
 * came; these copies are upright (EXIF orientation applied) and carry no metadata, such as the GPS
 * position a phone writes into its photos.
 */
import "server-only";
import sharp from "sharp";
import { UserError } from "@/lib/action-result";

/** Longest side of a document preview, in pixels: sharp enough for a grid card on a high-density screen. */
const PREVIEW_SIZE = 640;

/** Side of the square profile photo, in pixels. */
const PROFILE_PHOTO_SIZE = 320;

/** Longest side of the clinic's logo, in pixels: sharp on a printed letterhead. */
const LOGO_SIZE = 512;

async function render(make: () => Promise<Buffer>): Promise<Uint8Array> {
  try {
    return new Uint8Array(await make());
  } catch (error) {
    console.error("Image could not be processed:", error);
    throw new UserError("This image could not be read. It may be damaged: save it again as a JPEG or PNG and upload that.");
  }
}

/** A WebP preview of a document image. */
export function documentPreview(image: Uint8Array): Promise<Uint8Array> {
  return render(() =>
    sharp(image, { autoOrient: true })
      .resize({ width: PREVIEW_SIZE, height: PREVIEW_SIZE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer(),
  );
}

/** A square WebP profile photo, cropped around the most prominent part of the picture (usually the face). */
export function profilePhoto(image: Uint8Array): Promise<Uint8Array> {
  return render(() =>
    sharp(image, { autoOrient: true })
      .resize({ width: PROFILE_PHOTO_SIZE, height: PROFILE_PHOTO_SIZE, fit: "cover", position: "attention" })
      .webp({ quality: 80 })
      .toBuffer(),
  );
}

/** The clinic's logo as a PNG: the one format that keeps transparency and that PDF documents can embed. */
export function logoImage(image: Uint8Array): Promise<Uint8Array> {
  return render(() =>
    sharp(image, { autoOrient: true }).resize({ width: LOGO_SIZE, height: LOGO_SIZE, fit: "inside", withoutEnlargement: true }).png().toBuffer(),
  );
}
