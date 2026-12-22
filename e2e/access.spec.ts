import { expect, test } from "@playwright/test";
import type { Role } from "@/lib/permissions";
import { inDays } from "./support/clinic";
import { signedInAs } from "./support/settings";

/** What each role finds in the menu, with the clinic's default permissions. Everything else must stay closed, also by address. */
const PAGES = {
  Dashboard: "/",
  Patients: "/patients",
  Appointments: "/appointments",
  Calendar: "/calendar",
  Treatments: "/treatments",
  "Dental Records": "/dental-records",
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
  accountant: ["Appointments", "Calendar", "Treatments", "Dental Records", "Follow-ups", "Prescriptions", "Before & After"],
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
  for (const path of ["/", "/patients", "/billing", "/settings/export/download?data=all&format=xlsx", `/documents/${crypto.randomUUID()}`, `/billing/invoices/${crypto.randomUUID()}/pdf`]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(307);
    expect(response.headers().location, path).toContain("/login");
  }
  expect((await request.get("/api/cron/reminders")).status()).not.toBe(200);
  expect((await request.post("/api/messages/whatsapp", { data: {} })).status()).toBe(403);
  expect((await request.post("/api/messages/sms", { form: {} })).status()).toBe(403);
});
