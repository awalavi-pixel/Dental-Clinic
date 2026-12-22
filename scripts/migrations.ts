import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";

/** Brings the database's structure up to date with this version of the application. */
export async function applyMigrations(pool: Pool): Promise<void> {
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  // Enable RLS / revoke API-role grants on every table, including ones added by later migrations.
  await pool.query("select secure_public_schema()");
}
