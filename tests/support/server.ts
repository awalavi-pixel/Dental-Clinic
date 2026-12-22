import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv, promisify } from "node:util";

/** The PostgreSQL server tests may create databases on. Only this value is read from .env: tests never see the clinic's own settings. */
export function testServer(): string {
  const url = process.env.TEST_DATABASE_URL ?? (existsSync(".env") ? parseEnv(readFileSync(".env", "utf8")).TEST_DATABASE_URL : undefined);
  if (!url) throw new Error("Set TEST_DATABASE_URL (in .env) to a PostgreSQL server where the tests may create and drop databases. See the README (Tests).");
  return url;
}

/** Runs one of the project's scripts against a database, as `npm run …` does, and returns what it printed. */
export async function runScript(script: string, databaseUrl: string, options: { args?: string[]; settings?: Record<string, string> } = {}): Promise<string> {
  const env = { ...process.env, ...options.settings, DATABASE_URL: databaseUrl };
  const { stdout } = await promisify(execFile)("npx", ["tsx", script, ...(options.args ?? [])], { env });
  return stdout;
}
