import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { field, inDays, register, someone } from "./support/clinic";
import { signedInAs } from "./support/settings";

test.use({ storageState: signedInAs("receptionist") });

test("an X-ray is kept on the patient's file, and only for staff", async ({ page, request }) => {
  const patient = someone("Rukhsana");
  const image = await sharp({ create: { width: 800, height: 500, channels: 3, background: "#33475b" } }).png().toBuffer();
  await register(page, patient);
  await page.getByRole("link", { name: "Documents & X-rays" }).click();

  await test.step("a file that only calls itself a picture is refused", async () => {
    await page.getByRole("button", { name: "Upload", exact: true }).first().click();
    const form = page.getByRole("dialog");
    await field(form, "File").setInputFiles({ name: "scan.png", mimeType: "image/png", buffer: Buffer.from("<script>alert(1)</script>") });
    await field(form, "What is it").selectOption({ label: "X-ray" });
    await field(form, "Title").fill("Panoramic X-ray");
    await form.getByRole("button", { name: "Upload" }).click();
    await expect(form.getByRole("alert").first()).toBeVisible();
  });

  await test.step("the real one is stored", async () => {
    const form = page.getByRole("dialog");
    await field(form, "File").setInputFiles({ name: "opg.png", mimeType: "image/png", buffer: image });
    await field(form, "Date taken or issued").fill(inDays(-2));
    await form.getByRole("button", { name: "Upload" }).click();
    await expect(form).toBeHidden();
    await page.reload();
    await expect(page.getByText("Panoramic X-ray")).toHaveCount(1);
  });

  await test.step("staff can open it, nobody else can", async () => {
    const address = (await page.getByRole("link", { name: /Panoramic X-ray/ }).first().getAttribute("href"))!;
    const response = await page.request.get(address);
    expect(response.headers()["content-type"]).toBe("image/png");
    expect(await response.body()).toEqual(image);
    expect((await request.get(address, { maxRedirects: 0, headers: { cookie: "" } })).status()).toBe(307);
  });
});
