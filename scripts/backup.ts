/**
 * Copies everything the clinic has recorded into a folder: npm run backup -- /path/to/folder
 *
 *   <folder>/2026-12-22 23-00-05.zip   the records, one for each run
 *   <folder>/files/…                   every uploaded file, fetched once and shared by all copies
 *
 * It reads the same settings as the application, and is meant to run on another computer than the server.
 * A copy that was interrupted keeps ".part" at the end of its name. scripts/restore.ts brings a copy back.
 */
import "./env";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { toZoned } from "../src/lib/dates";
import { db, pool } from "../src/lib/db";
import { formatFileSize } from "../src/lib/files";
import { backUp, FILES, storedFiles } from "../src/server/backup";
import { recordBackup } from "../src/server/services/backups";
import { readFile } from "../src/server/storage";
import { forEachOf } from "./for-each-of";

/** Saves one stored file under its key. False when the file storage no longer has it. */
async function fetchFile(key: string, target: string): Promise<boolean> {
  const contents = await readFile(key);
  if (!contents) return false;
  await mkdir(path.dirname(target), { recursive: true });
  // Under another name until it is complete, so that a copy interrupted halfway is never taken for the file.
  const unfinished = `${target}.part`;
  await writeFile(unfinished, Buffer.from(await new Response(contents).arrayBuffer()));
  await rename(unfinished, target);
  return true;
}

async function main() {
  const folder = process.argv[2];
  if (!folder) throw new Error("Say where to keep the copy: npm run backup -- /path/to/folder");
  const { rows } = await pool.query<{ timezone: string }>("select timezone from clinic_settings");
  const now = new Date();
  const { date, time } = toZoned(now, rows[0].timezone);
  const copy = path.join(folder, `${date} ${time.replace(":", "-")}-${String(now.getSeconds()).padStart(2, "0")}.zip`);
  const unfinished = `${copy}.part`;
  await mkdir(folder, { recursive: true });
  await pipeline(backUp(pool, { withFiles: false }), createWriteStream(unfinished));

  // After the records, so every file that the copy refers to is looked for.
  const files = await storedFiles(pool);
  const missing: string[] = [];
  let fetched = 0;
  await forEachOf(files, async ({ key }) => {
    const target = path.join(folder, FILES, key);
    if (existsSync(target)) return;
    if (await fetchFile(key, target)) fetched++;
    else missing.push(key);
  });

  await rename(unfinished, copy);
  await recordBackup(db, null, "records and files");
  await pool.end();
  console.log(`Backup complete: ${copy}\nRecords: ${formatFileSize((await stat(copy)).size)}. Files: ${files.length - missing.length}, of which ${fetched} new.`);
  if (missing.length) throw new Error(`The file storage no longer has ${missing.length} of the clinic's files, and no earlier copy does either:\n${missing.join("\n")}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
