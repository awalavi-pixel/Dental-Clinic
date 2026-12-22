import { expect, test } from "@playwright/test";
import { formatDate } from "@/lib/dates";
import { expectPdf, field, figure, fillIn, inDays, register, someone } from "./support/clinic";
import { signedInAs } from "./support/settings";

test.use({ storageState: signedInAs("dentist") });

test("a dentist's visit: history, chart, plan, treatment, prescription, follow-up", async ({ page, browser }) => {
  const patient = someone("Parveen");
  const tab = (name: string) => page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name, exact: true });
  const tooth = (state: string) => page.getByRole("button", { name: `Lower left first molar (36)${state}`, exact: true });

  await test.step("the front desk books the patient and checks them in", async () => {
    const desk = await browser.newContext({ storageState: signedInAs("receptionist") });
    const reception = await desk.newPage();
    await register(reception, patient);
    await reception.getByRole("main").getByRole("link", { name: "Book appointment" }).click();
    await field(reception, "Dentist").selectOption({ label: "Dr. Maryam Khan" });
    await field(reception, "Time").fill("09:00");
    await reception.getByRole("button", { name: "Book appointment" }).click();
    await reception.getByLabel("Book this time anyway").check();
    await reception.getByRole("button", { name: "Book appointment" }).click();
    await reception.getByRole("button", { name: "Check in" }).click();
    await expect(reception.getByRole("button", { name: "Start treatment" })).toBeVisible();
    await desk.close();
  });

  await test.step("open the patient from today's appointments", async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "Appointments" }).first().click();
    await page.getByRole("row", { name: patient.name }).getByRole("link", { name: patient.name }).click();
    await expect(page.getByRole("button", { name: "Start treatment" })).toBeVisible();
    await page.getByRole("main").getByRole("link", { name: patient.name }).click();
    await expect(page.getByRole("heading", { level: 1, name: patient.name })).toBeVisible();
  });

  await test.step("write down the medical history; an allergy then stands out on the file", async () => {
    await page.getByRole("main").getByRole("link", { name: "Edit" }).click();
    await page.getByLabel("Diabetes").check();
    await fillIn(page, { Allergies: "Penicillin", "Medical alerts": "Faints at injections" });
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Faints at injections").first()).toBeVisible();
    await expect(page.getByText("Penicillin").first()).toBeVisible();
  });

  await test.step("record a finding on the chart", async () => {
    await tab("Chart").click();
    await tooth("").click();
    await field(page, "Condition").selectOption({ label: "Decayed" });
    await page.getByRole("button", { name: "O", exact: true }).click();
    await field(page, "Notes").fill("Deep, close to the pulp");
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(tooth(" — Decayed O")).toBeVisible();
    await page.reload();
    await expect(tooth(" — Decayed O")).toBeVisible();
  });

  await test.step("plan the treatment", async () => {
    await tab("Treatment plans").click();
    await page.getByRole("button", { name: "New treatment plan" }).first().click();
    const plan = page.getByRole("dialog");
    await field(plan, "Plan title").fill("Save tooth 36");
    await field(plan, "Treatment").selectOption({ label: "Root Canal Treatment" });
    await field(plan, "Estimate (PKR)").fill("14000");
    await plan.getByRole("button", { name: "Select teeth" }).click();
    await page.getByRole("button", { name: /^Lower left first molar \(36\)/ }).last().click();
    await page.getByRole("button", { name: "Done" }).click();
    await plan.getByRole("button", { name: "Create plan" }).click();
    await expect(page.getByRole("heading", { name: "Save tooth 36" })).toBeVisible();
    await page.getByRole("button", { name: "Patient accepted" }).click();
    await expect(page.getByText("Progress · 0 of 1 procedures done")).toBeVisible();
  });

  await test.step("treat the tooth, invoice it and arrange the next visit", async () => {
    await page.getByRole("main").getByRole("link", { name: "Record treatment" }).click();
    await fillIn(page, { "Clinical findings": "Pulp exposed", Diagnosis: "Irreversible pulpitis 36" });
    await field(page, "From treatment plan").selectOption({ index: 1 });
    await expect(field(page, "Price (PKR)")).toHaveValue("14000");
    await page.getByLabel("Schedule a follow-up").check();
    await fillIn(page, { "Due date": inDays(10), Reason: "Crown on 36" });
    await field(page, "Received now").fill("4000");
    await page.getByRole("button", { name: "Save treatment & invoice" }).click();
    await expect(page).toHaveURL(/tab=visits/);
    await expect(page.getByText("Irreversible pulpitis 36").first()).toBeVisible();
    await expect(figure(page, "Outstanding")).toHaveText("PKR 10,000");
  });

  await test.step("the plan, the chart and the follow-ups know about it", async () => {
    await tab("Treatment plans").click();
    await expect(page.getByText("Progress · 1 of 1 procedures done")).toBeVisible();
    await tab("Chart").click();
    await expect(tooth(" — Root Canal")).toBeVisible();
    await page.goto("/follow-ups");
    await page.getByPlaceholder("Patient, phone or reason").fill(patient.name);
    await expect(page.getByText("No follow-ups match here")).toBeVisible();
    await page.getByRole("link", { name: "Upcoming" }).click();
    await expect(page.getByRole("row", { name: patient.name })).toContainText("Crown on 36");
  });

  await test.step("plan the crown from the tooth itself", async () => {
    await page.getByRole("link", { name: patient.name, exact: true }).click();
    await tab("Chart").click();
    await tooth(" — Root Canal").click();
    await field(page, "Plan a treatment").selectOption({ label: "Dental Crowns" });
    await field(page, "Estimate (PKR)").fill("22000");
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(tooth(" — Root Canal, planned: Dental Crowns")).toBeVisible();
    await expect(page.getByRole("link", { name: "Record as done" })).toBeVisible();
  });

  await test.step("write a prescription, with the allergy in view", async () => {
    await tab("Prescriptions").click();
    await page.getByRole("link", { name: /New prescription/ }).first().click();
    await expect(page.getByText("Check before prescribing")).toBeVisible();
    await expect(page.getByText("Penicillin").first()).toBeVisible();
    await fillIn(page, { Medicine: "Medicine of the browser test", Dose: "1 tablet", "How often": "Twice a day", For: "5 days" });
    await page.getByRole("button", { name: "Issue prescription" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/RX-\d{6}/);
    await expectPdf(page, page.getByRole("link", { name: /PDF|Print/ }).first());
  });

  await test.step("everything is in the patient's timeline", async () => {
    await page.getByRole("main").getByRole("link", { name: patient.name }).first().click();
    await tab("Timeline").click();
    for (const entry of ["Root Canal Treatment", "PKR 14,000", "PKR 4,000", /RX-\d{6}/, "Crown on 36"]) await expect(page.getByRole("main").getByText(entry).first()).toBeVisible();
  });
});

test("a crown: ordered from the laboratory, sent back once, booked and fitted", async ({ page }) => {
  const patient = someone("Shakila");
  await register(page, patient);

  await test.step("order it from the patient's file", async () => {
    await page.getByRole("main").getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Order lab work" }).click();
    await fillIn(page, { Work: "Zirconia crown", Shade: "A2", "Instructions for the laboratory": "Light contacts" });
    await page.getByRole("button", { name: "Select teeth" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^Lower left first molar \(36\)/ }).click();
    await page.getByRole("button", { name: "Done" }).click();
    await field(page, "Laboratory").selectOption({ label: "Demo Dental Laboratory" });
    await page.getByRole("button", { name: "5 days" }).click();
    await page.getByRole("button", { name: "Save order" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Zirconia crown (36)" })).toBeVisible();
    await expect(page.getByText("Lab order saved")).toBeVisible();
    await expectPdf(page, page.getByRole("link", { name: "Slip" }));
  });
  const order = page.url().replace(/\?.*/, "");

  await test.step("it comes back with a fault, and goes out again with what to correct", async () => {
    await page.getByRole("button", { name: "Came back" }).click();
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Send back to the laboratory" }).click();
    await fillIn(page.getByRole("dialog"), { "What to correct": "Open margin", "Expected back": inDays(3) });
    await page.getByRole("dialog").getByRole("button", { name: "Send back" }).click();
    await expect(page.getByText(`Sent back ${formatDate(inDays(0))}: Open margin`)).toBeVisible();
  });

  await test.step("an appointment that comes too early says so", async () => {
    await page.getByRole("main").getByRole("link", { name: patient.name }).click();
    await page.getByRole("main").getByRole("link", { name: "Book appointment" }).click();
    await fillIn(page, { Date: inDays(1), Time: "08:00" });
    await page.getByRole("button", { name: "Book appointment" }).click();
    await page.getByLabel("Book this time anyway").check();
    await page.getByRole("button", { name: "Book appointment" }).click();
    await expect(page.getByText("Still at the laboratory: Zirconia crown (36)")).toBeVisible();
    await expect(page.getByText(/Call Demo Dental Laboratory .* if this appointment depends on it/)).toBeVisible();
  });

  await test.step("once it is back it is fitted with the treatment", async () => {
    await page.getByRole("link", { name: "Lab order" }).click();
    await expect(page).toHaveURL(order);
    await page.getByRole("button", { name: "Came back" }).click();
    await expect(page.getByText("Ready to fit")).toBeVisible();
    await page.getByRole("main").getByRole("link", { name: patient.name }).click();
    await page.getByRole("main").getByRole("link", { name: "Record treatment" }).click();
    await field(page, "Treatment").selectOption({ label: "Dental Crowns" });
    await field(page, "Price (PKR)").fill("16000");
    await page.getByRole("button", { name: "Select teeth" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^Lower left first molar \(36\)/ }).click();
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByLabel("Zirconia crown (36) fitted at this visit").check();
    await page.getByRole("button", { name: "Save treatment & invoice" }).click();
    await expect(page).toHaveURL(/tab=visits/);
    await page.goto(`/lab?view=finished&q=${encodeURIComponent(patient.name)}`);
    await expect(page.getByRole("row", { name: patient.name })).toContainText("Fitted");
  });
});
