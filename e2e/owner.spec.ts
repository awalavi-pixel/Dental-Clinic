import { text } from "node:stream/consumers";
import { expect, test } from "@playwright/test";
import { openPromise } from "yauzl";
import { field, figure, fillIn, register, signIn, someone } from "./support/clinic";
import { PASSWORD, signedInAs } from "./support/settings";

test.use({ storageState: signedInAs("owner") });

test("a price the owner sets is what the front desk bills, and the log says who did what", async ({ page, browser }) => {
  const patient = someone("Shaista");

  await test.step("the owner sets the price of a treatment, and who does it", async () => {
    await page.goto("/settings");
    await page.getByRole("link", { name: /^Treatments & prices/ }).click();
    await page.getByRole("button", { name: "Edit Aligners" }).click();
    const form = page.getByRole("dialog");
    await field(form, "Standard price (PKR)").fill("185000");
    await field(form, "Dentist").selectOption({ label: "Dr. Maryam Khan" });
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("row", { name: /^Aligners/ })).toContainText("PKR 185,000");
  });

  await test.step("the front desk bills it", async () => {
    const context = await browser.newContext({ storageState: signedInAs("receptionist") });
    const desk = await context.newPage();
    await register(desk, patient);
    await desk.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Billing" }).click();
    await desk.getByRole("main").getByRole("link", { name: "New invoice" }).click();
    await desk.getByRole("button", { name: "Add item" }).click();
    await field(desk, "Treatment").selectOption({ label: "Aligners" });
    await expect(field(desk, "Price (PKR)")).toHaveValue("185000");
    await desk.getByRole("button", { name: "Create invoice" }).click();
    await expect(figure(desk, "Balance due")).toHaveText("PKR 185,000");
    await desk.goto("/appointments/new");
    await field(desk, "Treatment").selectOption({ label: "Aligners" });
    await expect(field(desk, "Dentist").locator("option:checked")).toHaveText("Dr. Maryam Khan");
    await context.close();
  });

  await test.step("the owner sees who owes what", async () => {
    await page.goto("/billing?tab=outstanding");
    await page.getByPlaceholder("Patient name, ID or phone").fill(patient.phone);
    await expect(page.getByRole("columnheader", { name: "Balance (PKR)" })).toBeVisible();
    await expect(page.getByRole("row", { name: patient.name }).getByRole("cell", { name: "185,000" }).last()).toBeVisible();
  });

  await test.step("and who did what", async () => {
    await page.goto("/settings/audit?q=Aligners");
    const change = page.getByRole("row", { name: /Dr. Abdullah Arfeen.*Aligners/ }).first();
    await change.getByText("Details").click();
    await expect(change).toContainText("185,000");
    await page.goto(`/settings/audit?q=${encodeURIComponent(patient.name)}`);
    await expect(page.getByRole("row", { name: /Hina Siddiqui.*INV-\d{6}/ }).first()).toBeVisible();
  });
});

test("someone new gets their own sign-in, and loses it the moment they leave", async ({ page, browser }) => {
  const { name, phone } = someone("Adeel");
  const email = `${name.toLowerCase().replace(" ", ".")}@example.com`;
  const context = await browser.newContext({ storageState: undefined });
  const theirs = await context.newPage();
  let temporary = "";

  await test.step("the owner adds them", async () => {
    await page.goto("/staff");
    await page.getByRole("link", { name: "Add staff member" }).click();
    await fillIn(page, { "Full name": name, Phone: phone, Email: email });
    await field(page, "Role").selectOption({ label: "Accountant" });
    await page.getByRole("button", { name: "Add staff member" }).click();
    temporary = await page.getByTestId("temporary-password").innerText();
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(page.getByText(temporary)).toHaveCount(0);
  });

  await test.step("they choose a password nobody else knows", async () => {
    await theirs.goto("/login");
    await signIn(theirs, email, temporary);
    await fillIn(theirs, { "Current password": temporary, "New password": PASSWORD, "Confirm new password": PASSWORD });
    await theirs.getByRole("button", { name: /password/i }).click();
    await theirs.getByRole("link", { name: "Expenses", exact: true }).click();
    await expect(theirs.getByRole("heading", { level: 1, name: "Expenses" })).toBeVisible();
  });

  await test.step("when they leave, the next click signs them out", async () => {
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await field(page, "Employment status").selectOption({ label: "Inactive" });
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("main").getByText("Inactive").first()).toBeVisible();
    await theirs.getByRole("link", { name: "Patients", exact: true }).click();
    await expect(theirs).toHaveURL(/\/login/);
    await signIn(theirs, email);
    await expect(theirs.getByText("Incorrect email or password.")).toBeVisible();
  });
  await context.close();
});

test("the clinic's existing patients come in from its own list, and nobody twice", async ({ page }) => {
  const [mother, son] = [someone("Naheed"), someone("Zohaib")];
  // The son has no number of his own, and a spreadsheet has dropped the zero of hers.
  const rows = [
    "Patient name,Mobile no.,Sex,DOB,Registration date,Last visit,Allergy,File no.",
    `${mother.name},${mother.phone.replace(/\D/g, "").slice(1)},F,03/05/1990,02/11/2021,20/01/2024,Penicillin,17`,
    `${son.name},${mother.phone},M,14/08/2015,02/11/2021,,,18`,
    `${mother.name},${mother.phone},F,,,,,17`,
    "Wrong Number,12,M,,,,,19",
  ];
  const list = (lines: string[]) => ({ name: "patients.csv", mimeType: "text/csv", buffer: Buffer.from(lines.join("\r\n")) });

  await test.step("the list is checked before anything is saved", async () => {
    await page.goto("/settings");
    await page.getByRole("link", { name: /^Import patients/ }).click();
    const template = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download template" }).click();
    expect((await template).suggestedFilename()).toBe("patient-list.xlsx");
    await field(page, "File").setInputFiles(list(rows));
    await page.getByRole("button", { name: "Check the list" }).click();
    await expect(page.getByRole("row", { name: /^DOB/ })).toContainText("03/05/1990 → 3 May 1990");
    await expect(page.getByRole("row", { name: /^File no\./ })).toContainText("Not imported");
    await expect(page.getByRole("row", { name: /^4 / })).toContainText("Row 2 of this list");
    await expect(page.getByRole("row", { name: /Wrong Number/ })).toContainText("Phone “12”: Enter a valid phone number.");
  });

  await test.step("the others are registered", async () => {
    await page.getByRole("button", { name: "Import 2 patients" }).click();
    await expect(page.getByText("2 patients are registered")).toBeVisible();
    await page.goto(`/patients?q=${encodeURIComponent(mother.phone)}`);
    await expect(page.getByRole("row").filter({ hasText: son.name })).toContainText("2 Nov 2021");
    await page.getByRole("link", { name: mother.name }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: mother.name })).toBeVisible();
    await expect(page.getByText("Penicillin").first()).toBeVisible();
  });

  await test.step("the recall list knows when she was last here", async () => {
    await page.goto(`/follow-ups?view=recall&q=${encodeURIComponent(mother.name)}`);
    await expect(page.getByRole("link", { name: `Message ${mother.name} on WhatsApp` })).toHaveAttribute("href", /We%20last%20saw%20you%20on%2020%20Jan%202024\./);
  });

  await test.step("the corrected list brings in only who was missing", async () => {
    await page.goto("/settings/import");
    await field(page, "File").setInputFiles(list([...rows.slice(0, 4), `Right Number,${son.phone},M,,,,,19`]));
    await page.getByRole("button", { name: "Check the list" }).click();
    await page.getByRole("button", { name: "Import 1 patient", exact: true }).click();
    await expect(page.getByText("1 patient is registered")).toBeVisible();
  });
});

test("the owner takes a copy of every record home, and nobody else can", async ({ page, browser }) => {
  const patient = someone("Parveen");
  await register(page, patient);
  await page.goto("/settings");
  await page.getByRole("link", { name: /^Backup/ }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download records" }).click();
  expect((await download).suggestedFilename()).toMatch(/^clinic-backup-\d{4}-\d\d-\d\d\.zip$/);
  await expect(page.getByText(/Last made on .* by Dr\. Abdullah Arfeen/)).toBeVisible();

  const zip = await openPromise(await (await download).path());
  const records: Record<string, string> = {};
  for await (const entry of zip.eachEntry()) records[entry.fileName] = await text(await zip.openReadStreamPromise(entry));
  expect(records["records/patients.jsonl"]).toContain(patient.name);
  expect(records["backup.json"]).toContain('"audit_logs"');
  expect(Object.keys(records)).not.toContain("records/sessions.jsonl");

  const context = await browser.newContext({ storageState: signedInAs("manager") });
  expect((await context.request.get("/settings/backup/download")).status()).toBe(403);
  await context.close();
});
