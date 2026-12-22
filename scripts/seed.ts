/**
 * Base seed: the clinic's real profile (as provided by the clinic) and its service catalogue.
 * Idempotent — safe to run on every deploy. It never creates user accounts (the owner account is
 * created on first launch at /setup) and never sets treatment prices: the clinic enters those.
 */
import "./env";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../src/lib/db/schema";
import { databaseUrl } from "../src/lib/db/url";

type CatalogueEntry = {
  name: string;
  category: (typeof schema.treatmentCategory.enumValues)[number];
  chartCondition?: (typeof schema.toothCondition.enumValues)[number];
  requiresTooth?: boolean;
};

// Services offered by ARFEEN DENTAL CARE plus the standard catalogue groupings requested by the clinic.
const catalogue: CatalogueEntry[] = [
  { name: "Consultation", category: "general" },
  { name: "General Dentistry", category: "general" },
  { name: "Tooth Extraction", category: "general", chartCondition: "extracted", requiresTooth: true },
  { name: "Teeth Filling", category: "general", chartCondition: "filled", requiresTooth: true },
  { name: "Scaling & Polishing", category: "general" },
  { name: "Root Canal Treatment", category: "restorative", chartCondition: "root_canal", requiresTooth: true },
  { name: "Dental Crowns", category: "restorative", chartCondition: "crown", requiresTooth: true },
  { name: "Dental Implants", category: "restorative", chartCondition: "implant", requiresTooth: true },
  { name: "Dentures", category: "restorative" },
  { name: "Teeth Whitening", category: "cosmetic" },
  { name: "Veneers", category: "cosmetic", chartCondition: "veneer", requiresTooth: true },
  { name: "Cosmetic Dentistry", category: "cosmetic" },
  { name: "Braces", category: "orthodontics" },
  { name: "Aligners", category: "orthodontics" },
  { name: "Orthodontics", category: "orthodontics" },
  { name: "Orthodontic Follow-up", category: "orthodontics" },
  { name: "Pediatric Dentistry", category: "pediatric" },
  { name: "Maxillofacial Surgery", category: "surgery" },
  { name: "Endodontics", category: "endodontics" },
  { name: "Individual Tooth X-Ray", category: "diagnostic", requiresTooth: true },
];

async function main() {
  const pool = new Pool({ connectionString: databaseUrl(), max: 1 });
  const db = drizzle(pool, { schema });

  await db
    .insert(schema.clinicSettings)
    .values({
      id: 1,
      name: "ARFEEN DENTAL CARE",
      tagline: "Excellence in Dental Care, Always.",
      address: "C-1 Islam Plaza, Block 13, Federal B. Area",
      city: "Karachi",
      country: "Pakistan",
      phone: "0334-3538315",
      email: "arfeendentalcares@gmail.com",
      timezone: "Asia/Karachi",
      currency: "PKR",
      openingTime: "11:30",
      closingTime: "21:30",
      facilities: ["Individual Tooth X-Ray", "Intensive Care Unit", "Scale & Clean"],
      whatsappReminderTemplate:
        "Assalam-o-Alaikum {patient}, this is a reminder of your appointment at {clinic} on {date} at {time} with {dentist}. Please reply to confirm, or call {phone} to reschedule.",
      whatsappFollowUpTemplate:
        "Assalam-o-Alaikum {patient}, this is {clinic}. Your follow-up ({reason}) is due on {date}. Please reply here or call {phone} to book a convenient time.",
      whatsappPaymentTemplate:
        "Assalam-o-Alaikum {patient}, this is a gentle reminder from {clinic} that {amount} is outstanding on invoice {invoice}. For any questions please call {phone}. Thank you.",
    })
    .onConflictDoNothing();

  await db
    .insert(schema.treatments)
    .values(
      catalogue.map((entry, index) => ({
        name: entry.name,
        category: entry.category,
        chartCondition: entry.chartCondition ?? null,
        requiresTooth: entry.requiresTooth ?? false,
        sortOrder: index,
      })),
    )
    .onConflictDoNothing();

  await pool.end();
  console.log("Seed complete: clinic profile and service catalogue are in place.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
