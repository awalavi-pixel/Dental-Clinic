import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";
import * as schema from "@/lib/db/schema";
import { CLINIC_PROFILE, SERVICES } from "./clinic-profile";

/**
 * Makes a database ready for this version of the app: creates or changes its tables, and gives a new one the
 * clinic's profile and list of services. A database that is ready already stays as it is.
 */
export async function prepareDatabase(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    // Two copies of the app that start at the same moment take turns. The turn ends with the connection.
    await client.query("select pg_advisory_lock(hashtext('prepare database'))");
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });
    // Closes every table to the public interface of a hosted database, including tables that a later version added.
    await client.query("select secure_public_schema()");

    const [known] = await db.select({ id: schema.clinicSettings.id }).from(schema.clinicSettings);
    if (known) return;
    await db.transaction(async (tx) => {
      await tx.insert(schema.clinicSettings).values(CLINIC_PROFILE);
      await tx.insert(schema.treatments).values(SERVICES.map((service, sortOrder) => ({ ...service, sortOrder })));
    });
  } finally {
    client.release(true);
  }
}
