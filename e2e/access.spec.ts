import { expect, test } from "@playwright/test";
import type { Role } from "@/lib/permissions";
import { field, fillIn, inDays, someone } from "./support/clinic";
import { signedInAs } from "./support/settings";

/** What each role finds in the menu, with the clinic's default permissions. Everything else must stay closed, also by address. */
const PAGES = {
  Dashboard: "/",
  Patients: "/patients",
  Appointments: "/appointments",
  Calendar: "/calendar",
  Treatments: "/treatments",
  "Dental Records": "/dental-records",
  "Lab Work": "/lab",
  "Billing & Payments": "/billing",
  "Follow-ups": "/follow-ups",
  Prescriptions: "/prescriptions",
  "Before & After": "/gallery",
  Inventory: "/inventory",
  Expenses: "/expenses",
  "Reports & Analytics": "/reports",
  "Staff & Doctors": "/staff",
  Settings: "/settings",
} as const;
type Name = keyof typeof PAGES;

const CLOSED: Record<Role, Name[]> = {
  owner: [],
  dentist: ["Expenses", "Settings"],
  receptionist: ["Treatments", "Dental Records", "Prescriptions", "Expenses", "Reports & Analytics", "Settings"],
  accountant: ["Appointments", "Calendar", "Treatments", "Dental Records", "Lab Work", "Follow-ups", "Prescriptions", "Before & After"],
  manager: ["Treatments", "Dental Records", "Prescriptions"],
};

for (const role of Object.keys(CLOSED) as Role[]) {
  test.describe(role, () => {
    test.use({ storageState: signedInAs(role) });

    test("opens what the role allows and nothing else", async ({ page }) => {
      await page.goto("/");
      const menu = page.getByRole("complementary").getByRole("navigation");
      const open = (Object.keys(PAGES) as Name[]).filter((name) => !CLOSED[role].includes(name));
      // Some links carry a count after their name, such as "Appointments 7".
      expect((await menu.getByRole("link").allInnerTexts()).map((text) => text.split("\n")[0])).toEqual(open);
      for (const name of CLOSED[role]) {
        await page.goto(PAGES[name]);
        await expect(page.getByText("You don't have access"), name).toBeVisible();
      }
    });
  });
}

test("a dentist opens a colleague's patient only once the patient is booked with them", async ({ browser, baseURL }) => {
  const patient = someone("Nasreen");
  const pageOf = async (role: Role) => (await browser.newContext({ baseURL, storageState: signedInAs(role) })).newPage();
  const [owner, dentist] = [await pageOf("owner"), await pageOf("dentist")];

  await owner.goto("/patients/new");
  await fillIn(owner, { "Full name": patient.name, Phone: patient.phone, Allergies: "Penicillin" });
  // The dentist who registers a patient is the one who treats them, unless they choose somebody else.
  await expect(field(owner, "Assigned dentist").locator("option:checked")).toHaveText("Dr. Abdullah Arfeen");
  await owner.getByRole("button", { name: "Register patient" }).click();
  await expect(owner.getByRole("heading", { level: 1, name: patient.name })).toBeVisible();
  const file = new URL(owner.url()).pathname;
  const id = file.split("/").at(-1)!;
  await owner.goto(`${file}?tab=documents`);
  await owner.getByRole("button", { name: "Upload", exact: true }).first().click();
  const upload = owner.getByRole("dialog");
  await field(upload, "File").setInputFiles({ name: "lab.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 test") });
  await field(upload, "What is it").selectOption({ label: "Medical report" });
  await fillIn(upload, { Title: "Blood report" });
  await upload.getByRole("button", { name: "Upload" }).click();
  await expect(upload).toBeHidden();
  const document = (await owner.getByRole("link", { name: /Blood report/ }).first().getAttribute("href"))!;

  await test.step("until then the clinical record is closed, on every way to it", async () => {
    await dentist.goto(file);
    await expect(dentist.getByText(`You do not treat ${patient.name}`)).toBeVisible();
    await expect(dentist.getByRole("link", { name: "Chart", exact: true })).toHaveCount(0);
    for (const path of [file, `${file}?tab=documents`, `${file}/edit`, `${file}/print`, `/treatments/record?patient=${id}`, `/prescriptions/new?patient=${id}`]) {
      await dentist.goto(path);
      await expect(dentist.getByText(patient.name).first(), path).toBeVisible();
      // Not in what the browser was sent either.
      expect(await dentist.content(), path).not.toMatch(/Penicillin|Blood report/);
    }
    expect((await dentist.request.get(document)).status()).toBe(403);
  });

  await test.step("booking the patient opens it", async () => {
    await dentist.goto(file);
    await dentist.getByRole("link", { name: "Book with me" }).click();
    await expect(field(dentist, "Dentist").locator("option:checked")).toHaveText("Dr. Maryam Khan");
    await fillIn(dentist, { Date: inDays(40), Time: "08:00" });
    await dentist.getByRole("button", { name: "Book appointment" }).click();
    await dentist.getByLabel("Book this time anyway").check();
    await dentist.getByRole("button", { name: "Book appointment" }).click();
    await dentist.getByRole("main").getByRole("link", { name: patient.name }).first().click();
    await expect(dentist.getByText("Penicillin").first()).toBeVisible();
    await expect(dentist.getByRole("link", { name: "Chart", exact: true })).toBeVisible();
    expect((await dentist.request.get(document)).status()).toBe(200);
  });
});

test("exports and reports follow the role, also when asked for by address", async ({ browser, baseURL }) => {
  const report = (name: string) => `/reports/export?report=${name}&format=csv&from=${inDays(-30)}&to=${inDays(0)}&by=day`;
  const everything = "/settings/export/download?data=patients&format=csv";
  const status = async (role: Role, path: string) => {
    const context = await browser.newContext({ baseURL, storageState: signedInAs(role) });
    const response = await context.request.get(path);
    await context.close();
    return response.status();
  };
  for (const [role, path, expected] of [
    ["receptionist", report("financial"), 403],
    ["dentist", report("financial"), 403],
    ["accountant", report("financial"), 200],
    ["receptionist", everything, 403],
    ["dentist", everything, 403],
    ["manager", everything, 200],
  ] as const) expect(await status(role, path), `${role} ${path}`).toBe(expected);
});

test("nothing of the clinic opens without signing in", async ({ request }) => {
  for (const path of ["/", "/patients", "/billing", "/settings/export/download?data=all&format=xlsx", "/settings/import/template", "/settings/backup/download", `/documents/${crypto.randomUUID()}`, `/billing/invoices/${crypto.randomUUID()}/pdf`]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(307);
    expect(response.headers().location, path).toContain("/login");
  }
  expect((await request.get("/api/cron/reminders")).status()).not.toBe(200);
  expect((await request.post("/api/messages/whatsapp", { data: {} })).status()).toBe(403);
  expect((await request.post("/api/messages/sms", { form: {} })).status()).toBe(403);
});
