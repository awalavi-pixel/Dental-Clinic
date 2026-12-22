import { expect, type Locator, type Page } from "@playwright/test";
import { addDays, today } from "@/lib/dates";
import { PASSWORD } from "./settings";

/** The input with exactly this label, whether or not it is marked as required. */
export function field(scope: Page | Locator, label: string): Locator {
  return scope.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\*?$`));
}

export async function fillIn(scope: Page | Locator, values: Record<string, string>): Promise<void> {
  for (const [label, value] of Object.entries(values)) await field(scope, label).fill(value);
}

/** A date from today on, as date fields take it. */
export const inDays = (days: number) => addDays(today("Asia/Karachi"), days);

/** The value next to a term in a summary, such as "Balance due". */
export function figure(scope: Page | Locator, term: string): Locator {
  return scope.locator("dt", { hasText: new RegExp(`^${term}$`) }).first().locator("xpath=following-sibling::dd[1]");
}

/** Types into the patient search of a form and picks the patient. */
export async function pickPatient(page: Page, name: string): Promise<void> {
  await page.getByPlaceholder("Search by name, patient ID or phone").fill(name);
  await page.getByRole("option", { name }).click();
}

/** Registers a patient with the least the clinic asks for, and leaves their page open. */
export async function register(page: Page, patient: { name: string; phone: string }): Promise<void> {
  await page.goto("/patients/new");
  await fillIn(page, { "Full name": patient.name, Phone: patient.phone });
  await page.getByRole("button", { name: "Register patient" }).click();
  await expect(page.getByRole("heading", { level: 1, name: patient.name })).toBeVisible();
}

/** A document opened from the page, as the signed-in person: it must be a real PDF. */
export async function expectPdf(page: Page, link: Locator): Promise<void> {
  const response = await page.request.get((await link.getAttribute("href"))!);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("application/pdf");
  expect((await response.body()).subarray(0, 5).toString()).toBe("%PDF-");
}

export async function signIn(page: Page, email: string, password = PASSWORD): Promise<void> {
  await fillIn(page, { Email: email, Password: password });
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** A name and phone number nobody else has, so tests running side by side never meet each other's patients. */
export function someone(firstName: string): { name: string; phone: string } {
  const letters = "abcdefghijklmnoprstuwyz";
  const surname = Array.from({ length: 8 }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
  return { name: `${firstName} ${surname[0].toUpperCase()}${surname.slice(1)}`, phone: `0300-9${Math.floor(Math.random() * 1_000_000).toString().padStart(6, "0")}` };
}
