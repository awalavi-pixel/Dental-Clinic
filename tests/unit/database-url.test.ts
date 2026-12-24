import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { parse } from "pg-connection-string";
import { afterEach, describe, expect, it, vi } from "vitest";
import { databaseUrl } from "@/lib/db/url";

afterEach(() => vi.unstubAllEnvs());

function urlFor(address: string): string {
  vi.stubEnv("DATABASE_URL", address);
  return databaseUrl();
}

describe("the address of the database", () => {
  it("has to be set", () => {
    expect(() => urlFor("")).toThrow("DATABASE_URL is not set");
  });

  it.each(["postgres://a:b@localhost:5432/clinic", "postgres://a:b@127.0.0.1/clinic", "postgres://a:b@[::1]:5432/clinic", "postgres:///clinic?host=/var/run/postgresql"])(
    "may be on this machine: %s",
    (address) => {
      expect(urlFor(address)).toBe(address);
    },
  );

  it("on another machine has to say how the connection is encrypted", () => {
    expect(() => urlFor("postgres://a:b@db.example.com:5432/clinic")).toThrow("does not say how the connection to db.example.com is encrypted");
    const address = "postgres://a:b@db.example.com:5432/clinic?sslmode=verify-full";
    expect(urlFor(address)).toBe(address);
  });

  it("on another machine may be unencrypted only when that is written down", () => {
    const address = "postgres://a:b@db:5432/clinic?sslmode=disable";
    expect(urlFor(address)).toBe(address);
  });

  it("can be pasted as Supabase shows it: the server then has to prove with Supabase's certificate who it is", () => {
    const { ssl, user, password, host, port, database } = parse(urlFor("postgresql://postgres.abcdefgh:p%40ss%2Fword@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres"));
    expect({ user, password, host, port, database }).toEqual({ user: "postgres.abcdefgh", password: "p@ss/word", host: "aws-0-ap-southeast-1.pooler.supabase.com", port: "5432", database: "postgres" });
    expect(ssl).toEqual({ ca: readFileSync("certs/supabase-ca.crt", "utf8") });
    const certificate = new X509Certificate(readFileSync("certs/supabase-ca.crt"));
    expect(certificate.subject).toContain("CN=Supabase Root 2021 CA");
    expect(certificate.ca && certificate.verify(certificate.publicKey)).toBe(true);
    expect(() => urlFor("postgresql://a:b@supabase.com.example.org:5432/postgres")).toThrow("does not say how");
  });

  it("explains the two mistakes that are easily made with Supabase", () => {
    expect(() => urlFor("postgresql://postgres.abcdefgh:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres")).toThrow("Put the password of the database there");
    expect(() => urlFor("postgresql://postgres.abcdefgh:secret@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres")).toThrow("session pooler (port 5432)");
  });

  it("never puts the password into an error", () => {
    expect(() => urlFor("postgres://clinic:very-secret@db.example.com/clinic")).toThrow(/^(?!.*very-secret)/);
  });
});
