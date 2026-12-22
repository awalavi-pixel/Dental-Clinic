import { Client } from "pg";

/** The address of one database on the test server. */
export function databaseUrl(server: string, name: string): string {
  const url = new URL(server);
  url.pathname = `/${name}`;
  return url.toString();
}

async function onServer(server: string, work: (client: Client) => Promise<void>): Promise<void> {
  const client = new Client({ connectionString: server });
  await client.connect();
  try {
    await work(client);
  } finally {
    await client.end();
  }
}

export async function createDatabase(server: string, name: string, template?: string): Promise<void> {
  await onServer(server, async (client) => {
    await client.query(`create database ${name}${template ? ` template ${template}` : ""}`);
  });
}

/** Drops a database and the copies made of it (`name_…`), also the ones a crashed test is still connected to. */
export async function dropWithCopies(server: string, name: string): Promise<void> {
  await onServer(server, async (client) => {
    const { rows } = await client.query<{ datname: string }>("select datname from pg_database where datname = $1 or starts_with(datname, $1 || '_')", [name]);
    for (const { datname } of rows) await client.query(`drop database ${datname} with (force)`);
  });
}
