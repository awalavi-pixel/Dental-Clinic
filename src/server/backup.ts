import { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import type { Pool, PoolClient } from "pg";
import { ZipFile } from "yazl";
import { z } from "zod";
import { readFile } from "./storage";

/**
 * A copy of everything the clinic has recorded, as one zip file:
 *
 *   records/<table>.jsonl   one row in each line. PostgreSQL writes and reads them itself, so no value changes on the way
 *   files/<key>             the uploaded files, when asked for: X-rays, photos, reports, receipts
 *   backup.json             what the copy holds. It is written last, so a copy without it was cut off
 *
 * scripts/restore.ts brings a copy back.
 */
export const CONTENTS = "backup.json";
export const recordsOf = (table: string) => `records/${table}.jsonl`;
export const FILES = "files";

export const contentsSchema = z.object({
  madeAt: z.iso.datetime(),
  /** The last change to the structure of the database that the app knew when it made the copy. */
  migration: z.number(),
  tables: z.record(z.string(), z.object({ columns: z.array(z.string()), rows: z.number() })),
  /** The last number each counter has given out: patients, invoices, receipts… */
  counters: z.record(z.string(), z.string().nullable()),
  /** Files that the records mention and the file storage no longer has. */
  lost: z.array(z.string()),
});
export type BackupContents = z.infer<typeof contentsSchema>;

/** Who is signed in at the moment does not belong into a copy. */
const LEFT_OUT = ["sessions"];
const ROWS_AT_ONCE = 500;

export type StoredFile = { key: string; type: string };

/** Every file the clinic's records refer to. */
export async function storedFiles(database: Pool | PoolClient): Promise<StoredFile[]> {
  const { rows } = await database.query<StoredFile>(`
    select storage_key as key, mime_type as type from documents
    union all select thumbnail_key, 'image/webp' from documents where thumbnail_key is not null
    union all select receipt_key, receipt_mime from expenses where receipt_key is not null
    union all select photo_key, 'image/webp' from patients where photo_key is not null`);
  return rows;
}

const quoted = (name: string) => `"${name}"`;

/** The rows of a table, a few hundred at a time. Leaves their number in `table.rows`. */
async function* rowsOf(client: PoolClient, name: string, table: BackupContents["tables"][string]): AsyncGenerator<string> {
  await client.query(`declare rows_to_copy no scroll cursor for select row_to_json(r)::text as row from (select ${table.columns.map(quoted).join(", ")} from public.${quoted(name)}) r`);
  for (;;) {
    const { rows } = await client.query<{ row: string }>(`fetch ${ROWS_AT_ONCE} from rows_to_copy`);
    if (rows.length === 0) break;
    table.rows += rows.length;
    yield rows.map(({ row }) => `${row}\n`).join("");
  }
  await client.query("close rows_to_copy");
}

/** The copy, piece by piece, as it is written. The records are those of one moment, however long it takes. */
export async function* backUp(pool: Pool, options: { withFiles: boolean }): AsyncGenerator<Buffer> {
  const zip = new ZipFile();
  const output = zip.outputStream as Readable;
  zip.on("error", (error: Error) => output.destroy(error));
  let source: Readable | undefined;
  /** Puts one stream into the zip and waits until it is through. */
  const add = async (name: string, stream: Readable, compress: boolean) => {
    if (output.destroyed) {
      stream.destroy();
      throw new Error("Nobody is reading the copy any more.");
    }
    source = stream;
    zip.addReadStream(stream, name, { compress });
    await finished(stream);
  };

  const client = await pool.connect();
  const write = async () => {
    await client.query("begin isolation level repeatable read read only");
    const { rows: tables } = await client.query<{ name: string; columns: string[] }>(
      `select c.relname as name, array_agg(a.attname::text order by a.attnum) as columns
       from pg_class c join pg_attribute a on a.attrelid = c.oid
       where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and c.relname <> all ($1)
       group by c.relname order by c.relname`,
      [LEFT_OUT],
    );
    const { rows: counters } = await client.query<{ name: string; last: string | null }>("select sequencename as name, last_value::text as last from pg_sequences where schemaname = 'public'");
    const { rows: migrations } = await client.query<{ last: string }>("select max(created_at)::text as last from drizzle.__drizzle_migrations");
    const contents: BackupContents = {
      madeAt: new Date().toISOString(),
      migration: Number(migrations[0].last),
      tables: Object.fromEntries(tables.map(({ name, columns }) => [name, { columns, rows: 0 }])),
      counters: Object.fromEntries(counters.map(({ name, last }) => [name, last])),
      lost: [],
    };
    for (const [name, table] of Object.entries(contents.tables)) await add(recordsOf(name), Readable.from(rowsOf(client, name, table)), true);
    if (options.withFiles) {
      for (const { key } of await storedFiles(client)) {
        const file = await readFile(key);
        if (file) await add(`${FILES}/${key}`, Readable.fromWeb(file as ReadableStream), false);
        else contents.lost.push(key);
      }
    }
    zip.addBuffer(Buffer.from(JSON.stringify(contents, null, 2)), CONTENTS);
    zip.end();
  };

  const written = write().catch((error: Error) => void output.destroy(error));
  try {
    yield* output;
  } finally {
    // Whoever reads the copy may stop halfway.
    source?.destroy();
    client.release(true);
    await written;
  }
}
