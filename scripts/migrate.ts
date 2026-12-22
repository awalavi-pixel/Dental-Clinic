import "./env";
import { Pool } from "pg";
import { databaseUrl } from "../src/lib/db/url";
import { applyMigrations } from "./migrations";

async function main() {
  const pool = new Pool({ connectionString: databaseUrl(), max: 1 });
  await applyMigrations(pool);
  await pool.end();
  console.log("Migrations applied.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
