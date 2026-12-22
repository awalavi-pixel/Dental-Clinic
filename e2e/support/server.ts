import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { parseEnv, promisify } from "node:util";
import { createDatabase, databaseUrl, dropWithCopies } from "../../tests/support/databases";
import { startStorage } from "../../tests/support/fake-storage";
import { runScript, testServer } from "../../tests/support/server";
import { DATABASE, PORT, SETUP_TOKEN } from "./settings";

/**
 * The application as it runs in production, for the browser tests: a fresh build, with a database and
 * file storage of its own. Playwright starts this program and stops it with SIGTERM; it then drops the
 * database.
 */
async function main() {
  const server = testServer();
  // Still there only when an earlier run was killed.
  await dropWithCopies(server, DATABASE);
  await createDatabase(server, DATABASE);
  const storage = await startStorage();
  const database = databaseUrl(server, DATABASE);

  // Next.js reads .env for whatever is not set here, so every setting is: blank, or for the tests.
  const settings = Object.keys(parseEnv(readFileSync(".env.example", "utf8")));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...Object.fromEntries(settings.map((name) => [name, ""])),
    ...storage.environment,
    DATABASE_URL: database,
    DATABASE_POOL_MAX: "10",
    SETUP_TOKEN,
    NODE_ENV: "production",
  };
  const next = "node_modules/next/dist/bin/next";
  await Promise.all([
    promisify(execFile)(process.execPath, [next, "build"], { env }),
    runScript("scripts/migrate.ts", database).then(() => runScript("scripts/seed.ts", database)),
  ]);

  const app = spawn(process.execPath, [next, "start", "-p", String(PORT)], { env, stdio: "inherit" });
  process.once("SIGTERM", async () => {
    app.kill();
    await once(app, "exit");
    await storage.stop();
    await dropWithCopies(server, DATABASE);
    process.exit(0);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
