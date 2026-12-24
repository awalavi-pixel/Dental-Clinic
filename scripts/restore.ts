/**
 * Brings a copy of the clinic's data back: npm run restore -- "/path/to/2026-12-22 23-00-05.zip"
 *
 * DATABASE_URL and the STORAGE_ settings say where to. The database must be empty, so nothing is ever
 * overwritten; the file storage only receives the files it does not have. They are taken from the copy itself,
 * or from the folder "files" beside it, where scripts/backup.ts keeps them.
 */
import "./env";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool, type PoolClient } from "pg";
import { openPromise, type Entry, type ZipFile } from "yauzl";
import { databaseUrl } from "../src/lib/db/url";
import { CONTENTS, contentsSchema, FILES, recordsOf, storedFiles, type BackupContents } from "../src/server/backup";
import { prepareDatabase } from "../src/server/prepare-database";
import { hasFile, putFile } from "../src/server/storage";
import { forEachOf } from "./for-each-of";

const ROWS_AT_ONCE = 500;

/** One copy: what is in it, by name. */
class Copy {
  private constructor(
    private readonly zip: ZipFile,
    private readonly entries: Map<string, Entry>,
  ) {}

  static async open(file: string): Promise<Copy> {
    const zip = await openPromise(file, { autoClose: false }).catch(() => {
      throw new Error(`${file} is not a complete copy.`);
    });
    const entries = new Map<string, Entry>();
    for await (const entry of zip.eachEntry()) entries.set(entry.fileName, entry);
    return new Copy(zip, entries);
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  stream(name: string) {
    const entry = this.entries.get(name);
    if (!entry) throw new Error(`The copy has no ${name}.`);
    return this.zip.openReadStreamPromise(entry);
  }

  async contents(): Promise<BackupContents> {
    return contentsSchema.parse(JSON.parse((await buffer(await this.stream(CONTENTS))).toString("utf8")));
  }

  close(): void {
    this.zip.close();
  }
}

/** Not with node:readline, for which a line also ends at characters that a note may contain (U+2028). */
async function* linesOf(stream: Readable): AsyncGenerator<string> {
  let data = Buffer.alloc(0);
  for await (const chunk of stream) {
    data = Buffer.concat([data, chunk]);
    let start = 0;
    for (let end = data.indexOf("\n"); end !== -1; end = data.indexOf("\n", start)) {
      yield data.toString("utf8", start, end);
      start = end + 1;
    }
    data = data.subarray(start);
  }
}

/** Creates the tables as the app had them when it made the copy. */
async function createTables(pool: Pool, migration: number): Promise<void> {
  const journalFile = path.join("meta", "_journal.json");
  const journal: { entries: { when: number }[] } = JSON.parse(await readFile(path.join("drizzle", journalFile), "utf8"));
  const known = journal.entries.filter(({ when }) => when <= migration);
  if (known.at(-1)?.when !== migration) throw new Error("This copy was made by a newer version of the app. Get that version first.");
  const folder = await mkdtemp(path.join(tmpdir(), "restore-"));
  try {
    await cp("drizzle", folder, { recursive: true });
    await writeFile(path.join(folder, journalFile), JSON.stringify({ ...journal, entries: known }));
    await migrate(drizzle(pool), { migrationsFolder: folder });
  } finally {
    await rm(folder, { recursive: true });
  }
}

/** Runs `change` for every reference from one table to another. */
const forEveryReference = (change: string) => `do $$ declare reference record; begin
  for reference in select conrelid::regclass as source, conname from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace loop
    execute format('alter table %s alter constraint %I ${change}', reference.source, reference.conname);
  end loop;
end $$`;

async function fillTable(client: PoolClient, copy: Copy, name: string, { columns, rows }: BackupContents["tables"][string]): Promise<void> {
  const list = columns.map((column) => `"${column}"`).join(", ");
  let lines: string[] = [];
  let filled = 0;
  const insert = async () => {
    const { rowCount } = await client.query(`insert into public."${name}" (${list}) overriding system value select ${list} from json_populate_recordset(null::public."${name}", $1::json)`, [`[${lines.join(",")}]`]);
    filled += rowCount ?? 0;
    lines = [];
  };
  for await (const line of linesOf(await copy.stream(recordsOf(name)))) {
    lines.push(line);
    if (lines.length === ROWS_AT_ONCE) await insert();
  }
  if (lines.length) await insert();
  if (filled !== rows) throw new Error(`The copy should have ${rows} rows of "${name}", but has ${filled}.`);
}

/** Everything in one transaction: a restore that fails leaves no records behind. */
async function fillTables(client: PoolClient, copy: Copy, contents: BackupContents): Promise<void> {
  const tables = Object.entries(contents.tables);
  await client.query("begin");
  // The tables come one after another, so what they say about each other is checked at the end. The rules for
  // changing records do not apply either: these are the records as they were.
  await client.query(forEveryReference("deferrable initially deferred"));
  for (const [name] of tables) await client.query(`alter table public."${name}" disable trigger user`);
  for (const [name, table] of tables) await fillTable(client, copy, name, table);
  await client.query("set constraints all immediate");
  for (const [name] of tables) await client.query(`alter table public."${name}" enable trigger user`);
  await client.query(forEveryReference("not deferrable"));
  for (const [name, last] of Object.entries(contents.counters)) if (last !== null) await client.query("select setval(format('public.%I', $1::text)::regclass, $2::bigint)", [name, last]);
  await client.query("commit");
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Say which copy: npm run restore -- "/path/to/2026-12-22 23-00-05.zip"');
  const copy = await Copy.open(file);
  const contents = await copy.contents();

  const pool = new Pool({ connectionString: databaseUrl(), max: 1 });
  const { rows } = await pool.query<{ tables: number }>("select count(*)::int as tables from pg_tables where schemaname in ('public', 'drizzle')");
  if (rows[0].tables > 0) throw new Error("This database is not empty. A copy is only restored into a new, empty database, so that nothing is overwritten.");
  await createTables(pool, contents.migration);
  const client = await pool.connect();
  try {
    await fillTables(client, copy, contents);
  } finally {
    client.release(true);
  }
  // A copy from an older version of the application gets the changes made since.
  await prepareDatabase(pool);

  const files = await storedFiles(pool);
  await pool.end();
  const missing: string[] = [];
  let returned = 0;
  await forEachOf(files, async ({ key, type }) => {
    if (await hasFile(key)) return;
    const inCopy = `${FILES}/${key}`;
    const beside = path.join(path.dirname(file), FILES, key);
    if (copy.has(inCopy)) await putFile(key, await buffer(await copy.stream(inCopy)), type);
    else if (existsSync(beside)) await putFile(key, await readFile(beside), type);
    else return void missing.push(key);
    returned++;
  });
  copy.close();
  console.log(`Restored ${file}\nFiles: ${files.length - missing.length}, of which ${returned} were put back into the file storage.`);
  if (missing.length) throw new Error(`Neither the file storage nor the backup has these files:\n${missing.join("\n")}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
