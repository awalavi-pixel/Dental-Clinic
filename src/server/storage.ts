/**
 * File storage in an S3-compatible bucket (Supabase Storage, Cloudflare R2, AWS S3, MinIO), set by the
 * STORAGE_* environment variables. With none of them set, uploads are "not configured" and the forms
 * say so; with only some of them set, it is a configuration error and fails loudly.
 *
 * The bucket must be private. Files are only ever served through the application's own routes,
 * after a permission check, never through a public or pre-signed URL.
 */
import { GetObjectCommand, HeadBucketCommand, HeadObjectCommand, NoSuchKey, NotFound, PutObjectCommand, S3Client, S3ServiceException } from "@aws-sdk/client-s3";
import { UserError } from "@/lib/action-result";

const VARIABLES = {
  endpoint: "STORAGE_ENDPOINT",
  region: "STORAGE_REGION",
  bucket: "STORAGE_BUCKET",
  accessKeyId: "STORAGE_ACCESS_KEY_ID",
  secretAccessKey: "STORAGE_SECRET_ACCESS_KEY",
} as const;

type StorageConfig = Record<keyof typeof VARIABLES, string>;

function storageConfig(): StorageConfig | null {
  const entries = Object.entries(VARIABLES).map(([key, name]) => [key, process.env[name]?.trim() ?? ""] as const);
  const missing = entries.filter(([, value]) => !value).map(([key]) => VARIABLES[key as keyof typeof VARIABLES]);
  if (missing.length === entries.length) return null;
  if (missing.length) throw new Error(`File storage is partly configured: set ${missing.join(", ")} or remove the STORAGE_ variables.`);
  return Object.fromEntries(entries) as StorageConfig;
}

export type StorageStatus = { ready: boolean; error: string | null };

/** For forms and settings: whether files can be uploaded, without exposing any secret. */
export function storageStatus(): StorageStatus {
  try {
    return { ready: storageConfig() !== null, error: null };
  } catch (error) {
    return { ready: false, error: (error as Error).message };
  }
}

let connection: { bucket: string; client: S3Client } | null = null;

function bucket(): { bucket: string; client: S3Client } {
  if (connection) return connection;
  const config = storageConfig();
  if (!config) throw new UserError("File storage is not configured, so files cannot be uploaded or opened. See the README (File storage).");
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    // Path-style addressing (endpoint/bucket/key) is what Supabase Storage and MinIO require; R2 and AWS S3 accept it.
    forcePathStyle: true,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    // Checksums only where an operation requires them: not every S3-compatible service accepts the SDK's default CRC32 headers.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  connection = { bucket: config.bucket, client };
  return connection;
}

/** Asks the storage itself, because settings can be complete and still be wrong. Null when it works. */
export async function storageProblem(): Promise<string | null> {
  const { bucket: name, client } = bucket();
  try {
    await client.send(new HeadBucketCommand({ Bucket: name }));
    return null;
  } catch (error) {
    const status = error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined;
    if (status === 404) return `The storage has no bucket named ${name} (STORAGE_BUCKET).`;
    if (status === 403) return "The storage refuses the access key (STORAGE_ACCESS_KEY_ID and STORAGE_SECRET_ACCESS_KEY).";
    return `The storage does not answer: ${(error as Error).message}`;
  }
}

export async function putFile(key: string, body: Uint8Array, contentType: string): Promise<void> {
  const { bucket: name, client } = bucket();
  await client.send(new PutObjectCommand({ Bucket: name, Key: key, Body: body, ContentType: contentType, ContentLength: body.byteLength }));
}

export async function hasFile(key: string): Promise<boolean> {
  const { bucket: name, client } = bucket();
  try {
    await client.send(new HeadObjectCommand({ Bucket: name, Key: key }));
    return true;
  } catch (error) {
    if (error instanceof NotFound) return false;
    throw error;
  }
}

/** The file's contents as a stream, or null when the bucket no longer has it. */
export async function readFile(key: string): Promise<ReadableStream | null> {
  const { bucket: name, client } = bucket();
  try {
    const object = await client.send(new GetObjectCommand({ Bucket: name, Key: key }));
    if (!object.Body) throw new Error(`Storage returned no body for ${key}`);
    return object.Body.transformToWebStream();
  } catch (error) {
    if (error instanceof NoSuchKey) return null;
    throw error;
  }
}
