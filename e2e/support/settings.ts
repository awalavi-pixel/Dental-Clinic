import type { Role } from "@/lib/permissions";

/** Where the application under test runs, and what it starts with. */
export const PORT = 3200;
export const BASE_URL = `http://localhost:${PORT}`;
export const DATABASE = "adc_e2e";
export const SETUP_TOKEN = "setup-token-for-the-browser-tests";

/** Everyone's password, once they have chosen it at their first sign-in. */
export const PASSWORD = "Browser-tests-2026";

/** The owner is made at /setup, the others by the demo data. */
export const EMAILS: Record<Role, string> = {
  owner: "owner@example.com",
  dentist: "maryam.khan@example.com",
  receptionist: "hina.siddiqui@example.com",
  accountant: "kamran.ali@example.com",
  manager: "usman.raza@example.com",
};

/** The browser session of someone already signed in, saved by clinic.setup.ts. */
export const signedInAs = (role: Role) => `e2e/.sessions/${role}.json`;
