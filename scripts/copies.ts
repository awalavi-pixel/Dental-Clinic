/** What scripts/backup.ts and scripts/restore.ts have in common: how a copy of the clinic's data is laid out, and the tools it needs. */
import { spawn } from "node:child_process";
import type { Pool } from "pg";
import { databaseUrl } from "../src/lib/db/url";

/** In the folder of one copy. */
export const DUMP = "database.dump";
/** Beside the copies and shared by them: a stored file never changes, so one copy of it serves every backup. */
export const FILES = "files";

export type StoredFile = { key: string; type: string };

/** Every file the clinic's records refer to. */
export async function storedFiles(pool: Pool): Promise<StoredFile[]> {
  const { rows } = await pool.query<StoredFile>(`
    select storage_key as key, mime_type as type from documents
    union all select thumbnail_key, 'image/webp' from documents where thumbnail_key is not null
    union all select receipt_key, receipt_mime from expenses where receipt_key is not null
    union all select photo_key, 'image/webp' from patients where photo_key is not null`);
  return rows;
}

const AT_ONCE = 8;

/** Does `work` for every item, a few at a time. */
export async function forEachOf<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values();
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (const item of queue) await work(item);
    }),
  );
}

/** Runs a PostgreSQL tool on the database in DATABASE_URL and returns what it printed. The password is not among its arguments, where other users of the computer could read it. */
export async function postgresTool(tool: "pg_dump" | "pg_restore", args: string[], options: { connect: boolean }): Promise<string> {
  const url = new URL(databaseUrl());
  const password = decodeURIComponent(url.password);
  url.password = "";
  const child = spawn(tool, options.connect ? [...args, "--dbname", url.href] : args, { env: { ...process.env, PGPASSWORD: password }, stdio: ["ignore", "pipe", "inherit"] });
  const printed: Buffer[] = [];
  child.stdout.on("data", (chunk: Buffer) => printed.push(chunk));
  const code = await new Promise<number | null>((resolve, reject) => {
    child.once("error", (error: NodeJS.ErrnoException) => reject(error.code === "ENOENT" ? new Error(`${tool} was not found. Install the PostgreSQL client tools (README, Backups).`) : error));
    child.once("close", resolve);
  });
  if (code !== 0) throw new Error(`${tool} did not finish. Its own message is above.`);
  return Buffer.concat(printed).toString("utf8");
}
