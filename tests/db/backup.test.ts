import { createWriteStream } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { sql } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { db, pool } from "@/lib/db";
import { auditLogs, patients } from "@/lib/db/schema";
import { backUp as makeCopy } from "@/server/backup";
import { storeFile } from "@/server/files";
import { lastBackup, overdueBackup, recordBackup } from "@/server/services/backups";
import { createDocument, documentSchema } from "@/server/services/documents";
import { createExpense, expenseSchema } from "@/server/services/expenses";
import { setPatientPhoto } from "@/server/services/patients";
import { createDatabase, databaseUrl } from "../support/databases";
import { startStorage } from "../support/fake-storage";
import { runScript } from "../support/server";
import { bill, openClinic, pay, register } from "../support/clinic";

type Storage = Awaited<ReturnType<typeof startStorage>>;

const clinicDatabase = process.env.DATABASE_URL!;
/** A new, empty database beside the clinic's own. */
async function emptyDatabase(name: string): Promise<string> {
  const database = `${new URL(clinicDatabase).pathname.slice(1)}_${name}`;
  await createDatabase(inject("databaseServer"), database);
  return databaseUrl(inject("databaseServer"), database);
}
/** What people paste into notes: line breaks of three kinds, quotes, a backslash, Urdu, an emoji. */
const AWKWARD = `First line\nsecond\u2028third\r\n"quoted" \\n it's {fine}, زاہدہ 😀\tend`;
let storage: Storage;
let folder: string;

const copies = async () => (await readdir(folder)).filter((name) => name !== "files");
const restore = (copy: string, database: string, into: Storage) => runScript("scripts/restore.ts", database, { args: [path.join(folder, copy)], settings: into.environment });

/** Backs up without the earlier copies: they are named after the second they were made in, and a test is quicker than that. */
async function backUp(): Promise<string> {
  for (const copy of await copies()) await rm(path.join(folder, copy));
  return runScript("scripts/backup.ts", clinicDatabase, { args: [folder], settings: storage.environment });
}

/** What every table holds, in short. */
async function contentsOf(database: string): Promise<Record<string, string>> {
  const client = new Client({ connectionString: database });
  await client.connect();
  const { rows: tables } = await client.query<{ name: string }>("select tablename as name from pg_tables where schemaname = 'public'");
  const contents: Record<string, string> = {};
  for (const { name } of tables) {
    const { rows } = await client.query(`select count(*) || ' ' || coalesce(md5(string_agg(t::text, '|' order by t::text)), '') as digest from "${name}" t`);
    contents[name] = rows[0].digest;
  }
  await client.end();
  return contents;
}

beforeAll(async () => {
  storage = await startStorage();
  Object.entries(storage.environment).forEach(([name, setting]) => vi.stubEnv(name, setting));
  folder = await mkdtemp(path.join(tmpdir(), "backup-test-"));

  const clinic = await openClinic();
  const { id } = await register(clinic, { fullName: "Zahida Copy", internalNotes: AWKWARD }, { allergies: "Penicillin" });
  await pay(clinic, id, await bill(clinic, id, { items: [{ unitPrice: "1500.50" }] }), "500.25");
  const image = new TextEncoder().encode("a picture");
  const document = documentSchema(clinic.today).parse({ category: "xray", title: "OPG", takenOn: clinic.today });
  const [key, previewKey] = [await storeFile("documents", image, "image/png"), await storeFile("previews", image, "image/webp")];
  await createDocument(clinic.owner, id, document, { key, previewKey, name: "opg.png", type: "image/png", size: image.length });
  await setPatientPhoto(clinic.owner, id, await storeFile("patient-photos", image, "image/webp"));
  const expense = expenseSchema(clinic.today).parse({ category: "rent", amount: "100000", expenseDate: clinic.today, description: "Rent", paymentMethod: "cash" });
  const receipt = { key: await storeFile("expenses", image, "application/pdf"), name: "rent.pdf", type: "application/pdf" as const };
  await createExpense(clinic.owner, expense, receipt, clinic.settings.currency, crypto.randomUUID());
});
afterAll(async () => {
  await storage.stop();
  await rm(folder, { recursive: true });
});

describe("a copy of the clinic's data", () => {
  it("brings back every record, every rule and every file, into a new database and file storage", async () => {
    const before = await contentsOf(clinicDatabase);
    expect(await backUp()).toContain("Files: 4, of which 4 new.");
    const [copy] = await copies();

    const restored = await emptyDatabase("restored");
    const newStorage = await startStorage();
    expect(await restore(copy, restored, newStorage)).toContain("Files: 4, of which 4 were put back");
    await newStorage.stop();

    expect(await contentsOf(restored)).toEqual(before);
    expect(newStorage.files).toEqual(storage.files);
    const client = new Client({ connectionString: restored });
    await client.connect();
    expect((await client.query("select internal_notes from patients")).rows).toEqual([{ internal_notes: AWKWARD }]);
    await expect(client.query("delete from audit_logs")).rejects.toThrow(/audit/i);
    await expect(client.query("update payments set amount = 1")).rejects.toThrow(/payment/i);
    await expect(client.query("begin; delete from patients; select 1; commit")).rejects.toThrow(/foreign key/i);
    await client.query("rollback");
    const { rows } = await client.query("select count(*)::int as open from pg_tables where schemaname = 'public' and not rowsecurity");
    expect(rows[0].open).toBe(0);
    // The next patient gets the next number, not one that is taken.
    const next = "select nextval('patient_code_seq')::int as number";
    expect((await client.query(next)).rows).toEqual((await pool.query(next)).rows);
    await client.end();
  });

  it("can be one file with everything in it, as it is downloaded in the app", async () => {
    const file = path.join(folder, "downloaded.zip");
    await pipeline(makeCopy(pool, { withFiles: true }), createWriteStream(file));
    const elsewhere = await mkdtemp(path.join(tmpdir(), "laptop-"));
    await writeFile(path.join(elsewhere, "downloaded.zip"), await readFile(file));
    await rm(file);

    const newStorage = await startStorage();
    const database = await emptyDatabase("from_download");
    expect(await runScript("scripts/restore.ts", database, { args: [path.join(elsewhere, "downloaded.zip")], settings: newStorage.environment })).toContain("Files: 4, of which 4 were put back");
    await newStorage.stop();
    expect(newStorage.files).toEqual(storage.files);
    await rm(elsewhere, { recursive: true });
  });

  it("is never restored over existing records", async () => {
    const [copy] = await copies();
    await expect(restore(copy, clinicDatabase, storage)).rejects.toThrow("This database is not empty");
  });

  it("is refused when it was cut off", async () => {
    const [copy] = await copies();
    const whole = await readFile(path.join(folder, copy));
    await writeFile(path.join(folder, "cut-off.zip"), whole.subarray(0, whole.length - 200));
    await expect(restore("cut-off.zip", clinicDatabase, storage)).rejects.toThrow("is not a complete copy");
    await rm(path.join(folder, "cut-off.zip"));
  });

  it("is refused by an app that is older than the copy", async () => {
    const file = path.join(folder, "newer.zip");
    await pool.query("insert into drizzle.__drizzle_migrations (hash, created_at) values ('from the future', 4000000000000)");
    await pipeline(makeCopy(pool, { withFiles: false }), createWriteStream(file));
    await pool.query("delete from drizzle.__drizzle_migrations where created_at = 4000000000000");
    await expect(restore("newer.zip", await emptyDatabase("newer"), storage)).rejects.toThrow("made by a newer version of the app");
    await rm(file);
  });

  it("leaves nothing open when somebody stops halfway", async () => {
    const open = async () => (await pool.query("select count(*)::int as sessions from pg_stat_activity where datname = current_database() and state = 'idle in transaction'")).rows[0].sessions;
    const take = async (enough: number) => {
      let pieces = 0;
      for await (const piece of makeCopy(pool, { withFiles: true })) {
        expect(piece.length).toBeGreaterThan(0);
        if (++pieces === enough) break;
      }
      return pieces;
    };
    const all = await take(Infinity);
    // At the first piece, among the records, and among the files, which come last.
    for (const enough of [1, Math.round(all / 2), all - 4]) {
      expect(await take(enough)).toBe(enough);
      await vi.waitFor(async () => expect(await open()).toBe(0));
    }
  });

  it("fetches a file only once, and says when one is lost", async () => {
    storage.files.delete([...storage.files.keys()].find((key) => key.includes("documents/"))!);
    expect(await backUp()).toContain("Files: 4, of which 0 new.");
    await rm(path.join(folder, "files", "documents"), { recursive: true });
    await expect(backUp()).rejects.toThrow("no longer has 1 of the clinic's files");
  });

  it("needs to be told where to", async () => {
    await expect(runScript("scripts/backup.ts", clinicDatabase, { settings: storage.environment })).rejects.toThrow("Say where to keep the copy");
  });
});

describe("the reminder to make a copy", () => {
  it("comes when the last one, or the first patient, is more than a week old", async () => {
    // Earlier tests made copies; they are moved out of the way, because the log itself cannot be changed.
    await pool.query("alter table audit_logs disable trigger user");
    await db.delete(auditLogs).where(sql`${auditLogs.entityType} = 'backup'`);
    expect(await lastBackup()).toBeNull();
    expect(await overdueBackup()).toBeNull();
    await db.update(patients).set({ createdAt: sql`now() - interval '8 days'` });
    expect(await overdueBackup()).toEqual({ last: null });

    await recordBackup(db, null, "records");
    expect(await lastBackup()).toMatchObject({ by: "System" });
    expect(await overdueBackup()).toBeNull();
    await db.update(auditLogs).set({ at: sql`now() - interval '8 days'` }).where(sql`${auditLogs.entityType} = 'backup'`);
    expect((await overdueBackup())?.last).toBeInstanceOf(Date);
  });
});
