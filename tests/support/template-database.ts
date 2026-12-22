import type { TestProject } from "vitest/node";
import { createDatabase, databaseUrl, dropWithCopies } from "./databases";
import { runScript, testServer } from "./server";

declare module "vitest" {
  interface ProvidedContext {
    databaseServer: string;
    templateDatabase: string;
  }
}

/** Builds one database with the real migrations and base seed. Every test file works on its own copy of it; all of them are dropped at the end. */
export default async function setup(project: TestProject) {
  const server = testServer();
  const template = `adc_test_${process.pid}`;
  await createDatabase(server, template);
  await runScript("scripts/migrate.ts", databaseUrl(server, template));
  await runScript("scripts/seed.ts", databaseUrl(server, template));
  project.provide("databaseServer", server);
  project.provide("templateDatabase", template);
  return () => dropWithCopies(server, template);
}
