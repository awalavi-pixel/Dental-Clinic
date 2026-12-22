import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** Either the root database handle or an open transaction. */
export type DbOrTx = Database | Transaction;

function createDatabase(): { db: Database; pool: Pool } {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env and configure it.");
  const pool = new Pool({
    connectionString: url,
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
    // Without a limit, a page would wait forever when the database is unreachable or every connection is busy.
    connectionTimeoutMillis: 10_000,
  });
  // When the server drops an idle connection (restart, failover, pooler recycling) the pool discards it and
  // the next query opens a new one. Without a listener, Node would treat the event as fatal and exit.
  pool.on("error", (error) => console.error("Lost an idle database connection:", error.message));
  return { db: drizzle(pool, { schema }), pool };
}

// Reuse one pool per process (Next.js dev reloads modules on every change).
const globalForDb = globalThis as unknown as { __adcDb?: { db: Database; pool: Pool } };
const instance = globalForDb.__adcDb ?? createDatabase();
if (process.env.NODE_ENV !== "production") globalForDb.__adcDb = instance;

export const db = instance.db;
export const pool = instance.pool;
export { schema };
