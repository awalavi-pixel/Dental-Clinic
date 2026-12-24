import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { signedInAs } from "./support/settings";

test.use({ storageState: signedInAs("owner") });

test("the app can be installed like any other program", async ({ page, request }) => {
  await page.goto("/");

  await test.step("a browser finds everything it needs, also before anybody has signed in", async () => {
    const signedOut = { headers: { cookie: "" } };
    const manifest = await (await request.get((await page.locator("link[rel=manifest]").getAttribute("href"))!, signedOut)).json();
    expect(manifest).toMatchObject({ name: "ARFEEN DENTAL CARE", short_name: "ARFEEN", start_url: "/", display: "standalone" });
    for (const { src, sizes } of manifest.icons) {
      const { width, height, format } = await sharp(await (await request.get(src, signedOut)).body()).metadata();
      expect(`${width}x${height} ${format}`).toBe(`${sizes} png`);
    }
  });

  await test.step("the menu passes the browser's offer on", async () => {
    const account = page.getByRole("button", { name: /Dr\. Abdullah Arfeen/ });
    const install = page.getByRole("menuitem", { name: "Install on this device" });
    await account.click();
    await expect(page.getByRole("menuitem", { name: "My account" })).toBeVisible();
    await expect(install).toBeHidden();
    await page.keyboard.press("Escape");
    // Browsers without a screen never make the offer, so the test does.
    await page.evaluate(() => dispatchEvent(Object.assign(new Event("beforeinstallprompt"), { prompt: async () => void document.body.append("Install this app?") })));
    await account.click();
    await install.click();
    await expect(page.getByText("Install this app?")).toBeVisible();
  });
});

test("a page asks the server for itself, not for every page it links to", async ({ page }) => {
  const inAdvance: string[] = [];
  page.on("request", (sent) => {
    if (sent.headers()["rsc"]) inAdvance.push(sent.url());
  });
  await page.goto("/patients", { waitUntil: "networkidle" });
  expect(await page.getByRole("link").count()).toBeGreaterThan(20);
  expect(inAdvance).toEqual([]);
  await page.getByRole("complementary").getByRole("link", { name: "Inventory" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Inventory" })).toBeVisible();
  expect(inAdvance).toHaveLength(1);
});
