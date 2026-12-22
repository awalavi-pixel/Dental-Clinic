import { expect, test } from "@playwright/test";
import { field, figure, fillIn, register, someone } from "./support/clinic";
import { signedInAs } from "./support/settings";

test.use({ storageState: signedInAs("receptionist") });

const UNREACHABLE = "The clinic system cannot be reached";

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
  const patient = someone("Waheeda");
  await register(page, patient);
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Billing", exact: true }).click();
  await page.getByRole("main").getByRole("link", { name: "Create invoice" }).first().click();
  await page.getByRole("button", { name: "Add item" }).click();
  await fillIn(page, { Description: "Night guard", "Price (PKR)": "10000" });
  await page.getByRole("button", { name: "Create invoice" }).click();
  await expect(figure(page, "Balance due")).toHaveText("PKR 10,000");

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
