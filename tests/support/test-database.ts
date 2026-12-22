import { randomBytes } from "node:crypto";
import { afterAll, inject } from "vitest";
import { createDatabase, databaseUrl } from "./databases";

// Runs before each test file, so the application's modules connect to this file's own database.
const server = inject("databaseServer");
const template = inject("templateDatabase");
const name = `${template}_${randomBytes(4).toString("hex")}`;

await createDatabase(server, name, template);
process.env.DATABASE_URL = databaseUrl(server, name);

afterAll(async () => {
  const { pool } = await import("@/lib/db");
  await pool.end();
});
