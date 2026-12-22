import { expect, test } from "@playwright/test";
import { field, fillIn, signIn } from "./support/clinic";
import { EMAILS, PASSWORD } from "./support/settings";

test("a wrong password says so, and the right one opens the page that was asked for", async ({ page, context }) => {
  await page.goto("/billing?tab=payments");
  await expect(page).toHaveURL(/\/login\?next=/);
  await signIn(page, EMAILS.accountant, "not-the-password-1");
  await expect(page.getByRole("main").getByText("Incorrect email or password.")).toBeVisible();
  await expect(field(page, "Email")).toHaveValue(EMAILS.accountant);

  await signIn(page, EMAILS.accountant);
  await expect(page).toHaveURL("/billing?tab=payments");
  const [session] = await context.cookies();
  expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" });
});

test("a link never leads to another site after signing in", async ({ page }) => {
  await page.goto(`/login?next=${encodeURIComponent("//example.com/patients")}`);
  await signIn(page, EMAILS.accountant);
  await expect(page).toHaveURL("/");
});

test("signing out closes everything, also for the back button", async ({ page }) => {
  await page.goto("/login");
  await signIn(page, EMAILS.accountant);
  await page.getByRole("link", { name: "Patients", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Patients" })).toBeVisible();
  await page.getByRole("button", { name: /Kamran Ali/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/login");
  await page.goBack();
  await expect(page).toHaveURL(/\/login/);
  await expect(field(page, "Password")).toBeVisible();
});

test("five wrong passwords lock the account, for the right one too", async ({ page }) => {
  await page.goto("/login");
  for (let attempt = 1; attempt <= 4; attempt++) {
    await signIn(page, EMAILS.manager, `wrong-password-${attempt}`);
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  }
  await signIn(page, EMAILS.manager, "wrong-password-5");
  await expect(page.getByRole("main").getByText(/The account is locked/)).toBeVisible();
  await signIn(page, EMAILS.manager);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await expect(page).toHaveURL("/login");
});

test("a password never ends up in the address, even when the page has not finished loading", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/login");
  await fillIn(page, { Email: EMAILS.accountant, Password: PASSWORD });
  await field(page, "Password").press("Enter");
  await expect(field(page, "Password")).toHaveValue("");
  expect(page.url()).not.toContain(PASSWORD);
  await context.close();
});
