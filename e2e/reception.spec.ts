import { expect, test } from "@playwright/test";
import { addMonths } from "@/lib/dates";
import { expectPdf, field, figure, fillIn, inDays, pickPatient, register, someone } from "./support/clinic";
import { signedInAs } from "./support/settings";

test.use({ storageState: signedInAs("receptionist") });

test("a visit at the front desk: register, book, check in, invoice, part payment, the rest", async ({ page }) => {
  const patient = someone("Zarina");

  await test.step("register the patient", async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "Register patient" }).first().click();
    await fillIn(page, { "Full name": patient.name, "or Age": "34", Phone: patient.phone });
    await page.getByRole("button", { name: "Register patient" }).click();
    await expect(page.getByRole("heading", { level: 1, name: patient.name })).toBeVisible();
    await expect(figure(page, "Patient ID")).toHaveText(/^ADC-\d{6}$/);
  });

  await test.step("book today, outside clinic hours only after asking", async () => {
    await page.getByRole("main").getByRole("link", { name: "Book appointment" }).click();
    await field(page, "Time").fill("08:00");
    await page.getByRole("button", { name: "Book appointment" }).click();
    await page.getByLabel("Book this time anyway").check();
    await page.getByRole("button", { name: "Book appointment" }).click();
    await expect(page.getByText("Appointment booked")).toBeVisible();
  });

  await test.step("check the patient in", async () => {
    await page.getByRole("button", { name: "Check in" }).click();
    await expect(page.getByRole("button", { name: "Start treatment" })).toBeVisible();
    await page.goto("/appointments");
    const booking = page.getByRole("row", { name: patient.name });
    await expect(booking).toContainText("Arrived");
    await booking.getByRole("link", { name: patient.name }).click();
  });

  await test.step("invoice with a discount on an item and one on the whole", async () => {
    await page.getByRole("link", { name: "Invoice & payment" }).click();
    await page.getByRole("main").getByRole("link", { name: "Create invoice" }).first().click();
    await page.getByRole("button", { name: "Add item" }).click();
    await fillIn(page, { Description: "Night guard", Qty: "2", "Price (PKR)": "4500" });
    await field(page, "Discount").selectOption("percent");
    await page.getByLabel("Discount amount", { exact: true }).fill("10");
    await page.getByRole("button", { name: "Add item" }).click();
    await field(page, "Description").nth(1).fill("Mouthwash");
    await field(page, "Price (PKR)").nth(1).fill("1999.50");
    await field(page, "Invoice discount").selectOption("fixed");
    await page.getByLabel("Invoice discount amount").fill("100");
    await field(page, "Discount reason").fill("Returning family");
    await field(page, "Received now").fill("5000");
    await expect(figure(page, "Balance due")).toHaveText("PKR 4,999.50");
    await page.getByRole("button", { name: "Create invoice & receipt" }).click();
    // Somebody has to answer for a discount.
    await expect(field(page, "Authorised by")).toHaveAccessibleDescription("Select who authorised the discount.");
    await expect(field(page, "Authorised by")).toHaveAttribute("aria-invalid", "true");
    await field(page, "Authorised by").selectOption({ label: "Dr. Abdullah Arfeen" });
    await page.getByRole("button", { name: "Create invoice & receipt" }).click();
  });

  await test.step("the invoice adds up, and prints with its receipt", async () => {
    await expect(page.getByText("Partially paid")).toBeVisible();
    await expect(figure(page, "Subtotal")).toHaveText("PKR 10,999.50");
    await expect(figure(page, "Discounts")).toHaveText("PKR 1,000");
    await expect(figure(page, "Total")).toHaveText("PKR 9,999.50");
    await expect(figure(page, "Paid")).toHaveText("PKR 5,000");
    await expect(figure(page, "Balance due")).toHaveText("PKR 4,999.50");
    await expectPdf(page, page.getByRole("link", { name: "PDF", exact: true }));
    await expectPdf(page, page.getByRole("link", { name: /Receipt RCP-\d{6} PDF/ }));
  });

  await test.step("it goes to the device's share menu as a file, not as a link", async () => {
    await page.addInitScript(() => {
      navigator.canShare = () => true;
      navigator.share = async (shared) => {
        document.title = `Shared ${shared?.files?.[0].name}, ${shared?.files?.[0].type}, ${shared?.url}`;
      };
    });
    await page.reload();
    await page.getByRole("button", { name: "Share" }).click();
    await expect(page).toHaveTitle(/^Shared INV-\d{6}\.pdf, application\/pdf, undefined$/);
  });

  await test.step("collect the rest later", async () => {
    await page.getByRole("link", { name: patient.name }).click();
    await expect(figure(page, "Outstanding")).toHaveText("PKR 4,999.50");
    await page.getByRole("link", { name: "Collect payment" }).click();
    await page.getByRole("button", { name: "Everything due (PKR 4,999.50)" }).click();
    await field(page, "Method").selectOption({ label: "Easypaisa" });
    await page.getByRole("button", { name: "Record PKR 4,999.50" }).click();
    await expect(page.getByText(/Payment received — receipt RCP-\d{6}/)).toBeVisible();
    await expect(page.getByText("The invoice is now fully paid.")).toBeVisible();
    await page.goto("/patients");
    await page.getByPlaceholder(/^Name, ID, phone/).fill(patient.phone);
    await page.getByRole("link", { name: patient.name }).first().click();
    await expect(figure(page, "Outstanding")).toHaveText("PKR 0");
    await expect(figure(page, "Paid")).toHaveText("PKR 9,999.50");
  });

  await test.step("a call to make next month, noted from the dashboard", async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "Add follow-up" }).click();
    const form = page.getByRole("dialog");
    await pickPatient(page, patient.name);
    await field(form, "Reason").fill("Ask how the night guard fits");
    await form.getByRole("button", { name: "In 1 month" }).click();
    await form.getByRole("button", { name: "Schedule follow-up" }).click();
    await expect(form).toBeHidden();
    await expect(page).toHaveURL("/follow-ups");
    await page.getByRole("link", { name: "Upcoming" }).click();
    await expect(page.getByRole("row", { name: patient.name })).toContainText("Ask how the night guard fits");
  });
});

test("a time that is taken cannot be booked again, and a booking can be moved and cancelled", async ({ page }) => {
  const [first, second] = [someone("Imrana"), someone("Tahir")];
  await register(page, first);
  await register(page, second);
  const date = inDays(41);
  const slot = page.getByRole("button", { name: "2:00 PM", exact: true });

  await page.goto("/appointments/new");
  await pickPatient(page, first.name);
  await field(page, "Date").fill(date);
  await slot.click();
  await page.getByRole("button", { name: "Book appointment" }).click();
  await expect(page.getByText("Appointment booked")).toBeVisible();
  const booking = page.url();

  await page.goto("/appointments/new");
  await pickPatient(page, second.name);
  await field(page, "Date").fill(date);
  await expect(slot).toBeDisabled();
  await field(page, "Time").fill("14:10");
  await expect(page.getByText(`is booked for ${first.name}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Book appointment" })).toBeDisabled();

  await page.goto(booking);
  await page.getByRole("button", { name: "Reschedule" }).click();
  await field(page.getByRole("dialog"), "Time").fill("16:00");
  await page.getByRole("button", { name: "Save new time" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText(/4:00 PM – /).first()).toBeVisible();

  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Travelling that week");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel appointment" }).click();
  await expect(page.getByRole("button", { name: "Reinstate" })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Travelling that week").first()).toBeVisible();
});

test("a dentist's leave shows in the calendar, and booking on it asks first", async ({ page }) => {
  const patient = someone("Nadia");
  await register(page, patient);
  const date = inDays(47);
  await page.goto("/calendar");
  await page.getByRole("link", { name: "Days off" }).click();
  await page.getByRole("button", { name: "Add days off" }).click();
  const form = page.getByRole("dialog");
  await field(form, "Who").selectOption({ label: "Dr. Maryam Khan is away" });
  await fillIn(form, { "First day": date, Reason: "Conference" });
  await form.getByRole("button", { name: "Add days off" }).click();
  const leave = page.getByRole("row", { name: "Conference" });
  await expect(leave).toContainText("Nobody");

  await page.goto(`/appointments/new?date=${date}`);
  await pickPatient(page, patient.name);
  await field(page, "Dentist").selectOption({ label: "Dr. Maryam Khan" });
  const away = page.getByRole("main").getByText(/^Dr\. Maryam Khan is away on .* \(Conference\)\.$/);
  await expect(away).toBeVisible();
  await page.getByRole("button", { name: "1:00 PM", exact: true }).click();
  await page.getByRole("button", { name: "Book appointment" }).click();
  await expect(page.locator("[data-sonner-toast]")).toContainText("(Conference)");
  await page.getByLabel("Book this day anyway").click();
  await page.getByRole("button", { name: "Book appointment" }).click();
  await expect(page.getByText("Appointment booked")).toBeVisible();
  await expect(away).toBeVisible();

  await page.goto(`/calendar?view=day&date=${date}`);
  await expect(page.getByText("Away: Conference")).toBeVisible();
  await page.getByRole("link", { name: "Days off" }).click();
  await leave.getByRole("link", { name: "1 appointment to move" }).click();
  await expect(page.getByRole("row", { name: patient.name })).toBeVisible();
});

test("a booking is confirmed, moved and cancelled without leaving the calendar", async ({ page }) => {
  const patient = someone("Khadija");
  await register(page, patient);
  const date = inDays(43);
  await page.goto("/appointments/new");
  await pickPatient(page, patient.name);
  await field(page, "Date").fill(date);
  await page.getByRole("button", { name: "3:00 PM", exact: true }).click();
  await page.getByRole("button", { name: "Book appointment" }).click();
  await expect(page.getByText("Appointment booked")).toBeVisible();

  await page.goto(`/calendar?view=day&date=${date}`);
  const entry = page.getByRole("button", { name: patient.name });
  const card = page.getByRole("dialog", { name: patient.name });
  await entry.click();
  await card.getByRole("button", { name: "Confirm" }).click();
  await expect(card).toContainText("Confirmed");

  await card.getByRole("button", { name: "Reschedule" }).click();
  await page.getByRole("button", { name: "5:00 PM", exact: true }).click();
  await page.getByRole("button", { name: "Save new time" }).click();
  await expect(card).toContainText("5:00 PM – 5:30 PM");
  await expect(card).toContainText("Scheduled");

  await card.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Found another day");
  await page.getByRole("button", { name: "Cancel appointment" }).click();
  await expect(entry).toHaveCount(0);
  await expect(page).toHaveURL(`/calendar?view=day&date=${date}`);
});

test("patients who have not been in for a while are called, booked, or left in peace", async ({ page }) => {
  const [back, gone] = [someone("Nasreen"), someone("Tariq")];
  const lastYear = addMonths(inDays(0), -14);
  const row = (patient: { name: string }) => page.getByRole("row", { name: patient.name });
  const recall = async (patient: { name: string }) => {
    await page.goto(`/follow-ups?view=recall&q=${encodeURIComponent(patient.name)}`);
  };
  const more = async (patient: { name: string }, item: string) => {
    await row(patient).getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: item }).click();
  };

  for (const patient of [back, gone]) {
    await page.goto("/patients/new");
    await fillIn(page, { "Full name": patient.name, Phone: patient.phone, "Registration date": lastYear });
    await page.getByRole("button", { name: "Register patient" }).click();
    await expect(page.getByRole("heading", { level: 1, name: patient.name })).toBeVisible();
  }

  await test.step("the call is remembered on the list", async () => {
    await page.goto("/follow-ups");
    await page.getByRole("link", { name: "Recall" }).click();
    await page.getByPlaceholder("Patient or phone").fill(back.name);
    await expect(row(back)).toContainText("Not seen for 14 months");
    await expect(row(back)).toContainText("Not contacted");
    // The message does not claim a visit, because there has not been one.
    await expect(row(back).getByRole("link", { name: `Message ${back.name} on WhatsApp` })).toHaveAttribute("href", /ARFEEN%20DENTAL%20CARE\.%20Would%20you%20like%20to%20book/);
    await more(back, "Log a phone call");
    await field(page, "What was discussed").fill("No answer");
    await page.getByRole("button", { name: "Save call" }).click();
    await expect(row(back)).toContainText("No answer");
  });

  await test.step("a booked patient leaves the list", async () => {
    await row(back).getByRole("link", { name: "Book" }).click();
    await fillIn(page, { Date: inDays(44), Time: "12:00" });
    await page.getByRole("button", { name: "Book appointment" }).click();
    await expect(page.getByText("Appointment booked")).toBeVisible();
    await recall(back);
    await expect(page.getByText("No patients match here")).toBeVisible();
  });

  await test.step("so does one who will not be back, with the reason on file", async () => {
    await recall(gone);
    await more(gone, "Mark as inactive");
    await field(page, "Reason").fill("Moved to another city");
    await page.getByRole("button", { name: "Mark as inactive" }).click();
    await expect(page.getByText("No patients match here")).toBeVisible();
    await page.goto(`/patients?q=${gone.phone}`);
    await page.getByRole("link", { name: gone.name }).first().click();
    await expect(page.getByRole("main")).toContainText("Inactive: Moved to another city");
  });
});

test("the search above a list gives way to a click, and empties with the filters", async ({ page }) => {
  const patient = someone("Rukhsana");
  await register(page, patient);
  await page.goto("/patients");
  const search = page.getByPlaceholder(/^Name, ID, phone/);
  await search.fill(patient.name);
  await expect(page.getByText("1–1 of 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(search).toHaveValue("");
  await expect(page.getByText("1–1 of 1", { exact: true })).toBeHidden();

  // Chosen before the search has even started.
  await search.fill(patient.phone);
  await page.getByRole("link", { name: patient.name }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: patient.name })).toBeVisible();
});

test("registering someone twice shows the patient who is already there", async ({ page }) => {
  const patient = someone("Nasreen");
  await register(page, patient);
  await page.goto("/patients/new");
  await fillIn(page, { "Full name": patient.name, Phone: `+92 ${patient.phone.slice(1).replace("-", " ")}` });
  await page.getByRole("button", { name: "Register patient" }).click();
  await expect(page.getByText("Possible duplicate")).toBeVisible();
  await expect(page.getByText("Same phone number, Same name")).toBeVisible();
  await expect(page).toHaveURL("/patients/new");
});

test("on a phone the filters of a list stay behind a button", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/patients");
  const dentist = page.getByLabel("Any dentist");
  await expect(dentist).toBeHidden();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await dentist.selectOption({ label: "Dr. Maryam Khan" });
  await expect(page).toHaveURL(/dentist=/);
  await page.getByRole("button", { name: "Filters (1)" }).click();
  await expect(dentist).toBeHidden();
});
