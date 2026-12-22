/**
 * Copies everything the clinic has recorded into a folder: npm run backup -- /path/to/folder
 *
 *   <folder>/2026-12-22 23-00-05/database.dump   the whole database, one for each run
 *   <folder>/files/…                             every uploaded file, fetched once and shared by all copies
 *
 * It reads the same settings as the application, and is meant to run on another computer than the server.
 * A copy that was interrupted keeps "(incomplete)" in its name. scripts/restore.ts brings a copy back.
 */
import "./env";
import { existsSync } from "node:fs";
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import { toZoned } from "../src/lib/dates";
import { databaseUrl } from "../src/lib/db/url";
import { formatFileSize } from "../src/lib/files";
import { readFile } from "../src/server/storage";
import { DUMP, FILES, forEachOf, postgresTool, storedFiles } from "./copies";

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
  const pool = new Pool({ connectionString: databaseUrl(), max: 1 });
  const { rows } = await pool.query<{ timezone: string }>("select timezone from clinic_settings");
  const now = new Date();
  const { date, time } = toZoned(now, rows[0].timezone);
  const copy = path.join(folder, `${date} ${time.replace(":", "-")}-${String(now.getSeconds()).padStart(2, "0")}`);
  const unfinished = `${copy} (incomplete)`;
  await mkdir(unfinished, { recursive: true });

  const dump = path.join(unfinished, DUMP);
  // Only the application's own schemas: a hosted database, such as Supabase's, has others that belong to the host.
  const contents = ["--schema=public", "--schema=drizzle", "--extension=pg_trgm", "--extension=btree_gist"];
  await postgresTool("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", "--no-comments", ...contents, "--file", dump], { connect: true });

  // After the database, so every file that the copy refers to is looked for.
  const files = await storedFiles(pool);
  await pool.end();
  const missing: string[] = [];
  let fetched = 0;
  await forEachOf(files, async ({ key }) => {
    const target = path.join(folder, FILES, key);
    if (existsSync(target)) return;
    if (await fetchFile(key, target)) fetched++;
    else missing.push(key);
  });

  await rename(unfinished, copy);
  console.log(`Backup complete: ${copy}\nDatabase: ${formatFileSize((await stat(path.join(copy, DUMP))).size)}. Files: ${files.length - missing.length}, of which ${fetched} new.`);
  if (missing.length) throw new Error(`The file storage no longer has ${missing.length} of the clinic's files, and no earlier copy does either:\n${missing.join("\n")}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
