/**
 * Brings a copy made by scripts/backup.ts back: npm run restore -- "/path/to/folder/2026-12-22 23-00-05"
 *
 * DATABASE_URL and the STORAGE_ settings say where to. The database must be empty, so nothing is ever
 * overwritten; the file storage only receives the files it does not have.
 */
import "./env";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Pool } from "pg";
import { databaseUrl } from "../src/lib/db/url";
import { hasFile, putFile } from "../src/server/storage";
import { DUMP, FILES, forEachOf, postgresTool, storedFiles } from "./copies";
import { applyMigrations } from "./migrations";

/** Everything in one transaction: a restore that fails leaves the database empty, ready for another try. */
async function restoreDatabase(dump: string): Promise<void> {
  const work = await mkdtemp(path.join(tmpdir(), "restore-"));
  try {
    // Every database has a schema "public" already, so that one step of the copy is left out.
    const steps = (await postgresTool("pg_restore", ["--list", dump], { connect: false })).split("\n").filter((line) => !line.includes(" SCHEMA - public "));
    const list = path.join(work, "steps");
    await writeFile(list, steps.join("\n"));
    await postgresTool("pg_restore", ["--single-transaction", "--no-owner", "--no-privileges", "--use-list", list, dump], { connect: true });
  } finally {
    await rm(work, { recursive: true });
  }
}

async function main() {
  const copy = process.argv[2];
  if (!copy) throw new Error('Say which copy: npm run restore -- "/path/to/folder/2026-12-22 23-00-05"');
  const dump = path.join(copy, DUMP);
  if (!existsSync(dump)) throw new Error(`There is no ${DUMP} in ${copy}.`);

  const pool = new Pool({ connectionString: databaseUrl(), max: 1 });
  const { rows } = await pool.query<{ tables: number }>("select count(*)::int as tables from pg_tables where schemaname in ('public', 'drizzle')");
  if (rows[0].tables > 0) throw new Error("This database is not empty. A copy is only restored into a new, empty database, so that nothing is overwritten.");
  await restoreDatabase(dump);
  // A copy from an older version of the application gets the changes made since.
  await applyMigrations(pool);

  const files = await storedFiles(pool);
  await pool.end();
  const missing: string[] = [];
  let returned = 0;
  await forEachOf(files, async ({ key, type }) => {
    if (await hasFile(key)) return;
    const source = path.join(path.dirname(copy), FILES, key);
    if (!existsSync(source)) {
      missing.push(key);
      return;
    }
    await putFile(key, await readFile(source), type);
    returned++;
  });
  console.log(`Restored ${copy}\nFiles: ${files.length - missing.length}, of which ${returned} were put back into the file storage.`);
  if (missing.length) throw new Error(`Neither the file storage nor the backup has these files:\n${missing.join("\n")}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
