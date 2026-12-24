import { Pool } from "pg";
import type { TestProject } from "vitest/node";
import { prepareDatabase } from "@/server/prepare-database";
import { createDatabase, databaseUrl, dropWithCopies } from "./databases";
import { testServer } from "./server";

declare module "vitest" {
  interface ProvidedContext {
    databaseServer: string;
    templateDatabase: string;
  }
}

/** Prepares one database as the app does for a new installation. Every test file works on its own copy of it; all of them are dropped at the end. */
export default async function setup(project: TestProject) {
  const server = testServer();
  const template = `adc_test_${process.pid}`;
  await createDatabase(server, template);
  const pool = new Pool({ connectionString: databaseUrl(server, template), max: 1 });
  await prepareDatabase(pool);
  await pool.end();
  project.provide("databaseServer", server);
  project.provide("templateDatabase", template);
  return () => dropWithCopies(server, template);
}
