import { expect, test, type Page } from "@playwright/test";
import { field, figure, fillIn, register, someone } from "./support/clinic";
import { signedInAs } from "./support/settings";

test.use({ storageState: signedInAs("receptionist") });

const UNREACHABLE = "The clinic system cannot be reached";

/** Registers a patient, bills them 10,000, and leaves the invoice open. */
async function billed(page: Page, firstName: string) {
  const patient = someone(firstName);
  await register(page, patient);
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Billing", exact: true }).click();
  await page.getByRole("main").getByRole("link", { name: "Create invoice" }).first().click();
  await page.getByRole("button", { name: "Add item" }).click();
  await fillIn(page, { Description: "Night guard", "Price (PKR)": "10000" });
  await page.getByRole("button", { name: "Create invoice" }).click();
  await expect(figure(page, "Balance due")).toHaveText("PKR 10,000");
  return patient;
}

/** Opens a page and does something on it before any of its scripts have loaded. */
async function whileLoading(page: Page, path: string, act: () => Promise<unknown>) {
  const { promise: slow, resolve: arrive } = Promise.withResolvers<void>();
  await page.route("**/_next/static/**/*.js", async (route) => {
    await slow;
    await route.continue();
  });
  await page.goto(path, { waitUntil: "commit" });
  await act();
  arrive();
}

test("without a connection nothing typed is lost, and it can be saved once the connection is back", async ({ page, context }) => {
  const patient = someone("Shaista");
  const save = page.getByRole("button", { name: "Register patient" });
  await page.goto("/patients/new");
  await fillIn(page, { "Full name": patient.name, Phone: patient.phone });
  await expect(page.getByText("System online")).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText("No connection. Nothing can be saved")).toBeVisible();
  await save.click();
  await expect(page.getByText(UNREACHABLE)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("System online")).toBeVisible();
  await save.click();
  await expect(page.getByRole("heading", { level: 1, name: patient.name })).toBeVisible();
});

test("a payment whose answer got lost is not recorded a second time", async ({ page }) => {
  const patient = await billed(page, "Waheeda");
  await page.getByRole("main").getByRole("link", { name: "Record payment" }).click();
  await field(page, "Method").selectOption({ label: "Cash" });
  await page.getByLabel("Amount received (PKR)").fill("4000");
  const save = page.getByRole("button", { name: "Record PKR 4,000" });
  await page.route(
    (url) => url.pathname === "/billing/payments/new",
    async (route) => {
      await route.fetch(); // the server records the payment,
      await route.abort(); // and the connection drops before it can say so
    },
    { times: 1 },
  );
  await save.click();
  await expect(page.getByText(UNREACHABLE)).toBeVisible();
  await save.click();
  await expect(page.getByText("This was already saved").first()).toBeVisible();
  await expect(page.getByRole("row", { name: /INV-/ })).toContainText("PKR 6,000"); // what is still due

  await page.goto("/patients");
  await page.getByPlaceholder(/^Name, ID, phone/).fill(patient.phone);
  await page.getByRole("link", { name: patient.name }).first().click();
  await expect(figure(page, "Paid")).toHaveText("PKR 4,000");
  await expect(figure(page, "Outstanding")).toHaveText("PKR 6,000");
});

test("what somebody types before the page has finished loading is what gets saved", async ({ page }) => {
  const patient = await billed(page, "Farida");
  const recordPayment = await page.getByRole("main").getByRole("link", { name: "Record payment" }).getAttribute("href");

  await whileLoading(page, recordPayment!, async () => {
    await expect(page.getByLabel("Amount received (PKR)")).toHaveValue("10000");
    await page.getByLabel("Amount received (PKR)").fill("4000");
    await field(page, "Method").selectOption({ label: "Bank Transfer" });
  });
  await page.getByRole("button", { name: "Record PKR 4,000" }).click();
  await expect(figure(page, "Balance due")).toHaveText("PKR 6,000");
  await expect(page.getByRole("main").getByText("Bank Transfer").first()).toBeVisible();

  await whileLoading(page, "/appointments/new", () => page.getByPlaceholder("Search by name, patient ID or phone").fill(patient.name));
  await page.getByRole("option", { name: patient.name }).click();
  await expect(page.getByRole("button", { name: "Change patient" })).toBeVisible();
});
