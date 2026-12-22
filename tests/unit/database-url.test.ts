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

  it("never puts the password into an error", () => {
    expect(() => urlFor("postgres://clinic:very-secret@db.example.com/clinic")).toThrow(/^(?!.*very-secret)/);
  });
});
