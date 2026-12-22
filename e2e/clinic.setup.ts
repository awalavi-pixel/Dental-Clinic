import { expect, test as setup } from "@playwright/test";
import { databaseUrl } from "../tests/support/databases";
import { runScript, testServer } from "../tests/support/server";
import type { Role } from "@/lib/permissions";
import { field, fillIn, signIn } from "./support/clinic";
import { DATABASE, EMAILS, PASSWORD, SETUP_TOKEN, signedInAs } from "./support/settings";

/** What the README says to do with a new system, and the start of every other test. */
setup.describe.configure({ mode: "serial" });

setup("the owner sets up a new system", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Start setup" }).click();
  await fillIn(page, { "Setup token": "a guess", "Email (used to sign in)": EMAILS.owner, Password: PASSWORD, "Confirm password": PASSWORD });
  await page.getByRole("button", { name: "Create owner account" }).click();
  await expect(page.getByText("Incorrect token")).toBeVisible();

  await field(page, "Setup token").fill(SETUP_TOKEN);
  await page.getByRole("button", { name: "Create owner account" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Dr. Abdullah");
  await page.context().storageState({ path: signedInAs("owner") });

  // Nobody can claim the clinic a second time.
  await page.goto("/setup");
  await expect(page).toHaveURL("/");
});

setup("everyone else chooses their own password at their first sign-in", async ({ browser }) => {
  const output = await runScript("scripts/seed-demo.ts", databaseUrl(testServer(), DATABASE));
  const firstSignIn = async (role: Role) => {
    const temporary = output.match(new RegExp(`${EMAILS[role]}\\s+(\\S+)`))![1];
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("/login");
    await signIn(page, EMAILS[role], temporary);
    await expect(page.getByText("Please choose a new password")).toBeVisible();
    // Nothing else opens until then.
    await page.goto("/patients");
    await expect(page).toHaveURL("/change-password");
    await fillIn(page, { "Current password": temporary, "New password": PASSWORD, "Confirm new password": PASSWORD });
    await page.getByRole("button", { name: /password/i }).click();
    await expect(page).toHaveURL("/");
    await context.storageState({ path: signedInAs(role) });
    await context.close();
  };
  await Promise.all((["dentist", "receptionist", "accountant", "manager"] satisfies Role[]).map(firstSignIn));
});
