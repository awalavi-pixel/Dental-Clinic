import { parse } from "pg-connection-string";

/** This machine itself: what is sent there does not cross a network. */
const THIS_MACHINE = ["localhost", "127.0.0.1", "::1"];

/**
 * The address in DATABASE_URL. The driver silently connects without encryption when the address does not
 * mention it, so an address of another machine has to: patient records must not cross a network in plain text.
 */
export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
  const { host, ssl } = parse(url);
  const local = !host || host.startsWith("/") || THIS_MACHINE.includes(host);
  if (!local && ssl === undefined) {
    throw new Error(`DATABASE_URL does not say how the connection to ${host} is encrypted. Add sslmode=verify-full to it (README, Database).`);
  }
  return url;
}
