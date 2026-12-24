import { parse } from "pg-connection-string";

/** This machine itself: what is sent there does not cross a network. */
const THIS_MACHINE = ["localhost", "127.0.0.1", "::1"];

/** Supabase vouches for its servers with a certificate of its own, which computers do not know. The app brings it along. */
const SUPABASE = /\.supabase\.(com|co)$/;
const SUPABASE_CERTIFICATE = "certs/supabase-ca.crt";

/**
 * The address in DATABASE_URL. The driver silently connects without encryption when the address does not
 * mention it, so an address of another machine has to: patient records must not cross a network in plain text.
 * An address from Supabase can stay as Supabase shows it.
 */
export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
  if (url.includes("[YOUR-PASSWORD]")) throw new Error("DATABASE_URL still says [YOUR-PASSWORD]. Put the password of the database there.");
  const { host, port, ssl } = parse(url);
  if (!host || host.startsWith("/") || THIS_MACHINE.includes(host)) return url;
  const supabase = SUPABASE.test(host);
  if (supabase && port === "6543") throw new Error("DATABASE_URL is the address of Supabase's transaction pooler (port 6543). The app needs the one of the session pooler (port 5432).");
  if (ssl !== undefined) return url;
  if (!supabase) throw new Error(`DATABASE_URL does not say how the connection to ${host} is encrypted. Add sslmode=verify-full to it (README, Database).`);
  const address = new URL(url);
  address.searchParams.set("sslmode", "verify-full");
  address.searchParams.set("sslrootcert", SUPABASE_CERTIFICATE);
  return address.href;
}
