import type { clinicSettings, treatments } from "@/lib/db/schema";

/**
 * What a new installation starts with, as the clinic has given it. Afterwards the clinic changes everything in the
 * app itself. There are no prices, because the clinic has not given any: it enters them.
 */
export const CLINIC_PROFILE: typeof clinicSettings.$inferInsert = {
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
    "Assalam-o-Alaikum {patient}, this is a reminder of your appointment at {clinic} on {date} at {time} with {dentist}. To change it, please call {phone}.",
  whatsappFollowUpTemplate:
    "Assalam-o-Alaikum {patient}, this is {clinic}. Your follow-up ({reason}) is due on {date}. Please reply here or call {phone} to book a convenient time.",
  whatsappPaymentTemplate:
    "Assalam-o-Alaikum {patient}, this is a gentle reminder from {clinic} that {amount} is outstanding on invoice {invoice}. For any questions please call {phone}. Thank you.",
};

// Services offered by ARFEEN DENTAL CARE plus the standard catalogue groupings requested by the clinic.
export const SERVICES: (typeof treatments.$inferInsert)[] = [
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
