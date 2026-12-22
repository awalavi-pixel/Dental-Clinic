import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { storeFile } from "@/server/files";
import { createDocument, documentSchema } from "@/server/services/documents";
import { createExpense, expenseSchema } from "@/server/services/expenses";
import { setPatientPhoto } from "@/server/services/patients";
import { createDatabase, databaseUrl } from "../support/databases";
import { startStorage } from "../support/fake-storage";
import { runScript } from "../support/server";
import { bill, openClinic, pay, register } from "../support/clinic";

type Storage = Awaited<ReturnType<typeof startStorage>>;

const clinicDatabase = process.env.DATABASE_URL!;
const emptyDatabase = `${new URL(clinicDatabase).pathname.slice(1)}_restored`;
const restoredDatabase = databaseUrl(inject("databaseServer"), emptyDatabase);
let storage: Storage;
let folder: string;

const copies = async () => (await readdir(folder)).filter((name) => name !== "files");
const restore = (copy: string, database: string, into: Storage) => runScript("scripts/restore.ts", database, { args: [path.join(folder, copy)], settings: into.environment });

/** Backs up without the earlier copies: they are named after the second they were made in, and a test is quicker than that. */
async function backUp(): Promise<string> {
  for (const copy of await copies()) await rm(path.join(folder, copy), { recursive: true });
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
  const { id } = await register(clinic, { fullName: "Zahida Copy" }, { allergies: "Penicillin" });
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
    expect(await backUp()).toContain("Files: 4, of which 4 new.");
    const [copy] = await copies();

    await createDatabase(inject("databaseServer"), emptyDatabase);
    const newStorage = await startStorage();
    expect(await restore(copy, restoredDatabase, newStorage)).toContain("Files: 4, of which 4 were put back");
    await newStorage.stop();

    expect(await contentsOf(restoredDatabase)).toEqual(await contentsOf(clinicDatabase));
    expect(newStorage.files).toEqual(storage.files);
    const client = new Client({ connectionString: restoredDatabase });
    await client.connect();
    await expect(client.query("delete from audit_logs")).rejects.toThrow(/audit/i);
    await expect(client.query("update payments set amount = 1")).rejects.toThrow(/payment/i);
    const { rows } = await client.query("select count(*)::int as open from pg_tables where schemaname = 'public' and not rowsecurity");
    expect(rows[0].open).toBe(0);
    await client.end();
  });

  it("is never restored over existing records", async () => {
    const [copy] = await copies();
    await expect(restore(copy, clinicDatabase, storage)).rejects.toThrow("This database is not empty");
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
