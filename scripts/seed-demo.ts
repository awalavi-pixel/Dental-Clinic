/**
 * Demo data for trying the system out: invented patients and about a year of invented activity, so
 * every screen and report has something to show. Nothing in it is real: names are combined at random,
 * phone numbers use an unassigned range, emails use example.com, medicines are placeholders, and the
 * amounts are illustrative. They are NOT the clinic's prices, and the catalogue's prices stay unset.
 *
 * Use a separate evaluation database, never the clinic's own: it refuses once any patient exists.
 * Order: start the app, which prepares the database, create the owner at /setup, then npm run db:seed-demo.
 */
import "./env";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { db, pool, schema, type Transaction } from "../src/lib/db";
import { hashPassword, temporaryPassword } from "../src/lib/auth/password";
import type { PaymentMethod } from "../src/lib/billing";
import { addDays, addMonths, clockFromMinutes, endOfMonth, formatClock, formatDate, minutesOfDay, startOfMonth, today as todayIn, toZoned, weekday, zonedToUtc } from "../src/lib/dates";
import { labWorkName } from "../src/lib/lab";
import { expenseCategoryLabels, paymentMethodLabels } from "../src/lib/labels";
import { calculateInvoice, formatMoney, money, paymentState, sum, toDb, type DiscountInput } from "../src/lib/money";
import { sortTeeth, SURFACE_CONDITIONS, type Surface } from "../src/lib/teeth";
import { fillTemplate } from "../src/lib/utils";
import { describeDifference } from "../src/server/services/closing";
import { markInactive } from "../src/server/services/patients";
import { listRecall } from "../src/server/services/recall";
import { loadSettings } from "../src/server/services/settings";

/* ------------------------------------------------------------- randomness */

// Seeded, so the demo looks the same on every run made on a given day.
let state = 20_260_101;
function random(): number {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
}
const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
const chance = (probability: number) => random() < probability;
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
function weighted<T>(options: readonly (readonly [T, number])[]): T {
  let r = random() * options.reduce((n, [, w]) => n + w, 0);
  for (const [value, weight] of options) if ((r -= weight) < 0) return value;
  return options[options.length - 1][0];
}

/* ------------------------------------------------------- invented material */

const MALE = ["Ahsan", "Bilal", "Danish", "Ehsan", "Fahad", "Faisal", "Hamza", "Haris", "Imran", "Junaid", "Kashif", "Nabeel", "Noman", "Omer", "Qasim", "Rizwan", "Saad", "Salman", "Shahzaib", "Talha", "Umair", "Waqas", "Yasir", "Zain", "Zubair"];
const FEMALE = ["Aliya", "Amna", "Anum", "Areeba", "Ayesha", "Bushra", "Farah", "Hafsa", "Hira", "Iqra", "Javeria", "Kiran", "Laiba", "Maha", "Mehwish", "Nida", "Rabia", "Rimsha", "Saba", "Sadia", "Sana", "Sidra", "Uzma", "Zainab", "Zoya"];
const SURNAMES = ["Abbasi", "Ansari", "Aslam", "Baig", "Butt", "Chaudhry", "Farooqi", "Ghani", "Hashmi", "Iqbal", "Jamil", "Kazmi", "Lodhi", "Malik", "Memon", "Mirza", "Mughal", "Nadeem", "Qureshi", "Rauf", "Rehman", "Sheikh", "Siddiqui", "Tariq", "Usmani", "Waheed", "Zafar"];
const AREAS = ["Federal B. Area", "Gulshan-e-Iqbal", "North Nazimabad", "Nazimabad", "Gulistan-e-Jauhar", "Liaquatabad", "Clifton", "PECHS"];

type Step = { after: readonly [number, number]; minutes: 30 | 60; procedures: string[]; next?: string };
type Course = { teeth?: { from: string[]; count: readonly [number, number] }; finding?: "decayed" | "missing"; plan?: string; steps: Step[] };

const BACK_TEETH = ["14", "15", "16", "17", "24", "25", "26", "27", "34", "35", "36", "37", "44", "45", "46", "47"];
const FRONT_TEETH = ["13", "12", "11", "21", "22", "23"];
const PRIMARY_TEETH = ["54", "55", "64", "65", "74", "75", "84", "85"];
const EXAMINATION: Step = { after: [0, 0], minutes: 30, procedures: ["Consultation", "Individual Tooth X-Ray"] };

const COURSES = {
  checkup: { steps: [{ after: [0, 0], minutes: 30, procedures: ["Consultation"] }] },
  cleaning: {
    steps: [
      { after: [0, 0], minutes: 30, procedures: ["Consultation", "Scaling & Polishing"], next: "Six-month check-up and cleaning" },
      { after: [165, 200], minutes: 30, procedures: ["Scaling & Polishing"] },
    ],
  },
  filling: {
    teeth: { from: BACK_TEETH, count: [1, 2] },
    finding: "decayed",
    steps: [
      { ...EXAMINATION, next: "Filling" },
      { after: [2, 12], minutes: 30, procedures: ["Teeth Filling"] },
    ],
  },
  rootCanal: {
    teeth: { from: BACK_TEETH, count: [1, 1] },
    finding: "decayed",
    plan: "Root canal and crown",
    steps: [
      { ...EXAMINATION, next: "Root canal treatment" },
      { after: [2, 9], minutes: 60, procedures: ["Root Canal Treatment"], next: "Crown after root canal" },
      { after: [10, 24], minutes: 60, procedures: ["Dental Crowns"] },
    ],
  },
  extraction: {
    teeth: { from: ["18", "28", "38", "48", ...BACK_TEETH], count: [1, 1] },
    finding: "decayed",
    steps: [
      { ...EXAMINATION, next: "Extraction" },
      { after: [1, 8], minutes: 30, procedures: ["Tooth Extraction"], next: "Healing check after extraction" },
      { after: [7, 10], minutes: 30, procedures: ["Consultation"] },
    ],
  },
  whitening: {
    steps: [
      { after: [0, 0], minutes: 30, procedures: ["Consultation", "Scaling & Polishing"], next: "Whitening session" },
      { after: [5, 14], minutes: 60, procedures: ["Teeth Whitening"] },
    ],
  },
  veneers: {
    teeth: { from: FRONT_TEETH, count: [2, 4] },
    plan: "Front teeth veneers",
    steps: [
      { after: [0, 0], minutes: 30, procedures: ["Consultation"], next: "Veneers" },
      { after: [10, 20], minutes: 60, procedures: ["Veneers"] },
    ],
  },
  braces: {
    plan: "Orthodontic treatment with braces",
    steps: [
      { after: [0, 0], minutes: 30, procedures: ["Consultation"], next: "Fit braces" },
      { after: [7, 18], minutes: 60, procedures: ["Braces"], next: "Monthly braces adjustment" },
      ...Array.from({ length: 9 }, (): Step => ({ after: [27, 34], minutes: 30, procedures: ["Orthodontic Follow-up"], next: "Monthly braces adjustment" })),
    ],
  },
  implant: {
    teeth: { from: ["16", "26", "36", "46"], count: [1, 1] },
    finding: "missing",
    plan: "Implant with crown",
    steps: [
      { ...EXAMINATION, next: "Implant placement" },
      { after: [10, 25], minutes: 60, procedures: ["Dental Implants"], next: "Crown on implant" },
      { after: [90, 120], minutes: 60, procedures: ["Dental Crowns"] },
    ],
  },
  dentures: {
    plan: "Dentures",
    steps: [
      { after: [0, 0], minutes: 30, procedures: ["Consultation"], next: "Fit dentures" },
      { after: [12, 22], minutes: 60, procedures: ["Dentures"] },
    ],
  },
  child: {
    steps: [
      { after: [0, 0], minutes: 30, procedures: ["Pediatric Dentistry"], next: "Six-month check-up for a child" },
      { after: [150, 190], minutes: 30, procedures: ["Pediatric Dentistry"] },
    ],
  },
  childFilling: {
    teeth: { from: PRIMARY_TEETH, count: [1, 1] },
    finding: "decayed",
    steps: [
      { after: [0, 0], minutes: 30, procedures: ["Pediatric Dentistry"], next: "Filling" },
      { after: [3, 12], minutes: 30, procedures: ["Teeth Filling"] },
    ],
  },
} satisfies Record<string, Course>;
type CourseName = keyof typeof COURSES;

const CHILD_MIX: [CourseName, number][] = [["child", 6], ["childFilling", 5]];
const ADULT_MIX: [CourseName, number][] = [["checkup", 14], ["cleaning", 22], ["filling", 20], ["rootCanal", 15], ["extraction", 11], ["whitening", 5], ["veneers", 2], ["braces", 5], ["implant", 3]];
const SENIOR_MIX: [CourseName, number][] = [["checkup", 14], ["cleaning", 16], ["filling", 14], ["rootCanal", 12], ["extraction", 20], ["implant", 5], ["dentures", 8]];

/** What a laboratory makes for these treatments, and what a patient who still has to come for it is followed up for. */
const LAB_WORK: Record<string, string[]> = { "Dental Crowns": ["PFM crown", "Zirconia crown"], "Veneers": ["Porcelain veneers"], "Dentures": ["Complete denture", "Partial denture"] };
const FITTINGS = ["Crown after root canal", "Crown on implant", "Veneers", "Fit dentures"];
/** Work outside a treatment plan, so that something is at every stage today: sent and due in days from today, and whether it is back. */
const OTHER_LAB_WORK = [
  { work: "Night guard", sent: -2, due: 5, back: false },
  { work: "Study models", sent: -4, due: 3, back: false },
  { work: "Retainer", sent: -9, due: -2, back: false },
  { work: "Partial denture", sent: -11, due: -1, back: true },
  { work: "Denture repair", sent: -6, due: -2, back: true },
];

/** Illustrative amounts for the demo's invoices only (per tooth where a tooth applies). */
const DEMO_AMOUNTS: Record<string, number> = {
  "Consultation": 1_000,
  "Individual Tooth X-Ray": 500,
  "Scaling & Polishing": 4_000,
  "Teeth Filling": 3_500,
  "Tooth Extraction": 3_000,
  "Root Canal Treatment": 14_000,
  "Dental Crowns": 16_000,
  "Dental Implants": 85_000,
  "Dentures": 40_000,
  "Teeth Whitening": 18_000,
  "Veneers": 20_000,
  "Braces": 110_000,
  "Orthodontic Follow-up": 1_500,
  "Pediatric Dentistry": 2_000,
};
const INSTALMENTS_FROM = 60_000;

const METHOD_MIX: [PaymentMethod, number][] = [["cash", 54], ["easypaisa", 14], ["jazzcash", 12], ["card", 11], ["bank_transfer", 9]];
const SOURCE_MIX = [["walk_in", 30], ["referral", 26], ["google", 14], ["facebook", 10], ["instagram", 8], ["phone", 6], ["whatsapp", 6]] as const;
const DISCOUNT_REASONS = ["Returning patient", "Family discount", "Senior citizen", "Student"];
const CANCEL_REASONS = ["Patient asked to cancel", "Patient is travelling", "Rebooked by phone"];

const DEMO_STOCK = [
  { name: "Examination gloves (medium)", category: "Gloves", unit: "box", min: 10, opening: 24, monthlyUse: 14, cost: 900, buys: 16 },
  { name: "Surgical masks", category: "Masks", unit: "box", min: 6, opening: 14, monthlyUse: 7, cost: 350, buys: 8 },
  { name: "Composite resin A2", category: "Dental composites", unit: "syringe", min: 4, opening: 8, monthlyUse: 3, cost: 2_800, buys: 3, expires: 210 },
  { name: "Local anaesthetic cartridges", category: "Anaesthetics", unit: "cartridge", min: 60, opening: 150, monthlyUse: 74, cost: 85, buys: 70, expires: 24 },
  { name: "Dental needles 27G", category: "Needles", unit: "box", min: 3, opening: 6, monthlyUse: 2, cost: 1_100, buys: 2 },
  { name: "Diamond burs", category: "Dental burs", unit: "pack", min: 5, opening: 10, monthlyUse: 4, cost: 750, buys: 4 },
  { name: "Autoclave pouches", category: "Sterilisation supplies", unit: "box", min: 4, opening: 9, monthlyUse: 4, cost: 1_250, buys: 4 },
  { name: "Surface disinfectant", category: "Sterilisation supplies", unit: "bottle", min: 3, opening: 6, monthlyUse: 3, cost: 950, buys: 3, expires: 160 },
  { name: "Alginate impression powder", category: "Impression materials", unit: "pack", min: 3, opening: 5, monthlyUse: 2, cost: 1_600, buys: 2, expires: 75 },
  { name: "Cotton rolls", category: "Other consumables", unit: "pack", min: 8, opening: 18, monthlyUse: 9, cost: 280, buys: 9 },
];

/* --------------------------------------------------------------- helpers */

/** Inserts in batches, inside the seed's one transaction. */
async function insertAll<T extends PgTable>(tx: Transaction, table: T, rows: T["$inferInsert"][]): Promise<void> {
  for (let i = 0; i < rows.length; i += 400) await tx.insert(table).values(rows.slice(i, i + 400));
}

type Actor = { id: string; name: string };
type AuditRow = typeof schema.auditLogs.$inferInsert;

async function main() {
  const settings = await loadSettings();
  const tz = settings.timezone;
  const currency = settings.currency;
  const now = new Date();
  const today = todayIn(tz);
  const at = (date: string, minutes: number) => zonedToUtc(date, clockFromMinutes(minutes), tz);

  const [{ existing }] = await db.select({ existing: sql<number>`count(*)::int` }).from(schema.patients);
  if (existing > 0) throw new Error(`This database already has ${existing} patient(s). Demo data only goes into a separate, empty evaluation database.`);
  const [ownerRow] = await db.select({ id: schema.staff.id, name: schema.staff.fullName }).from(schema.staff).where(eq(schema.staff.role, "owner"));
  if (!ownerRow) throw new Error("Create the owner account at /setup first, then run the demo seed.");
  const owner: Actor = ownerRow;

  const catalogue = new Map((await db.select().from(schema.treatments)).map((t) => [t.name, t]));
  const treatmentNamed = (name: string) => {
    const t = catalogue.get(name);
    if (!t) throw new Error(`The catalogue has no "${name}". Demo data needs the list of services a new installation starts with.`);
    return t;
  };

  /* ---------------------------------------------------------------- staff */

  const team = [
    { fullName: "Dr. Maryam Khan", role: "dentist", designation: "Associate Dentist", email: "maryam.khan@example.com" },
    { fullName: "Hina Siddiqui", role: "receptionist", designation: "Front desk", email: "hina.siddiqui@example.com" },
    { fullName: "Kamran Ali", role: "accountant", designation: "Accountant", email: "kamran.ali@example.com" },
    { fullName: "Usman Raza", role: "manager", designation: "Clinic Manager", email: "usman.raza@example.com" },
  ] as const;
  const joined = addMonths(today, -15);
  const passwords = team.map(() => temporaryPassword());
  const staffRows = await Promise.all(
    team.map(async (member, i) => ({
      ...member,
      id: randomUUID(),
      phone: `0300-00000${10 + i}`,
      joiningDate: joined,
      loginEnabled: true,
      passwordHash: await hashPassword(passwords[i]),
      mustChangePassword: true,
      createdAt: at(joined, 720),
    })),
  );
  const [maryam, hina, kamran, usman] = staffRows.map((s): Actor => ({ id: s.id, name: s.fullName }));

  /* ------------------------------------------------------------- patients */

  type Patient = typeof schema.patients.$inferInsert & { id: string; age: number; dentist: Actor };
  const patients: Patient[] = [];
  const medical: (typeof schema.patientMedicalHistory.$inferInsert)[] = [];
  const names = new Set<string>();
  const firstMonth = addMonths(startOfMonth(today), -13);
  for (let m = 0; m <= 13; m++) {
    const month = addMonths(firstMonth, m);
    const lastDay = m === 13 ? today : endOfMonth(month);
    const wholeMonth = 15 + Math.round(m * 0.7) + int(-3, 3);
    const count = m === 13 ? Math.max(4, Math.round((wholeMonth * Number(today.slice(8))) / 30)) : wholeMonth;
    const dates = Array.from({ length: count }, () => addDays(month, int(0, Number(lastDay.slice(8)) - 1))).sort();
    for (const registrationDate of dates) {
      const age = weighted([[int(4, 13), 13], [int(14, 19), 9], [int(20, 49), 55], [int(50, 78), 23]]);
      const gender = chance(0.54) ? "female" : "male";
      let fullName: string;
      do fullName = `${pick(gender === "female" ? FEMALE : MALE)} ${pick(SURNAMES)}`;
      while (names.has(fullName));
      names.add(fullName);
      const n = patients.length + 1;
      const phone = `0300-0001${String(n).padStart(3, "0")}`;
      const registrationSource = weighted(SOURCE_MIX);
      const referrer = registrationSource === "referral" && patients.length > 5 && chance(0.7) ? pick(patients) : null;
      const id = randomUUID();
      patients.push({
        id,
        fullName,
        gender,
        age,
        dateOfBirth: addDays(addMonths(registrationDate, -12 * age), -int(0, 360)),
        dobEstimated: chance(0.2),
        phone,
        whatsapp: chance(0.75) ? phone : null,
        email: chance(0.3) ? `${fullName.toLowerCase().replace(" ", ".")}@example.com` : null,
        address: pick(AREAS),
        city: "Karachi",
        guardianName: age < 16 ? `${pick(chance(0.5) ? MALE : FEMALE)} ${fullName.split(" ")[1]}` : null,
        registrationDate,
        category: weighted([["regular", 86], ["vip", 5], ["corporate", 5], ["staff_family", 2], ["charity", 2]]),
        registrationSource,
        referredByPatientId: referrer?.id ?? null,
        referredByName: registrationSource === "referral" && !referrer ? `${pick(chance(0.5) ? MALE : FEMALE)} ${pick(SURNAMES)}` : null,
        assignedDentistId: null,
        dentist: chance(0.6) ? owner : maryam,
        createdById: hina.id,
      });
      const conditions = chance(0.28) ? [weighted(age > 45 ? [["Diabetes", 5], ["Hypertension", 6], ["Heart disease", 1]] : [["Asthma", 4], ["Thyroid disorder", 2], ["Smoker / tobacco use", 3]])] : [];
      const allergies = chance(0.09) ? "Penicillin" : null;
      medical.push({ patientId: id, conditions, allergies, medicalAlerts: conditions.includes("Heart disease") ? "Heart disease: confirm with the patient's physician before procedures" : null, updatedById: hina.id });
    }
  }
  for (const p of patients) p.assignedDentistId = p.dentist.id;

  /* -------------------------------------------- appointments and treatment */

  const opening = minutesOfDay(settings.openingTime);
  const slots = Math.floor((minutesOfDay(settings.closingTime) - opening) / 30);
  const taken = new Map<string, Set<number>>();
  /** Reserves a free time with the dentist on that day; null when the day is full. */
  function reserve(dentistId: string, date: string, minutes: number): number | null {
    const used = taken.get(`${dentistId}|${date}`) ?? new Set<number>();
    const length = minutes / 30;
    const free = Array.from({ length: slots - length + 1 }, (_, s) => s).filter((s) => Array.from({ length }, (_, i) => s + i).every((x) => !used.has(x)));
    if (!free.length) return null;
    const start = pick(free);
    for (let i = 0; i < length; i++) used.add(start + i);
    taken.set(`${dentistId}|${date}`, used);
    return opening + start * 30;
  }
  const nextOpenDay = (date: string) => {
    let d = date;
    while (!settings.workingDays.includes(weekday(d))) d = addDays(d, 1);
    return d;
  };

  const appointments: (typeof schema.appointments.$inferInsert & { id: string })[] = [];
  const visits: (typeof schema.visits.$inferInsert & { id: string })[] = [];
  const records: (typeof schema.treatmentRecords.$inferInsert & { id: string })[] = [];
  const chartHistory: (typeof schema.dentalChartHistory.$inferInsert)[] = [];
  const chart = new Map<string, typeof schema.dentalCharts.$inferInsert>();
  const plans: (typeof schema.treatmentPlans.$inferInsert)[] = [];
  const planItems: (typeof schema.treatmentPlanItems.$inferInsert & { id: string })[] = [];
  const followUps: (typeof schema.followUps.$inferInsert & { id: string; dueDate: string })[] = [];
  const prescriptions: (typeof schema.prescriptions.$inferInsert & { id: string; at: Date })[] = [];
  const invoices: (typeof schema.invoices.$inferInsert & { id: string; total: string; at: Date })[] = [];
  const invoiceItems: (typeof schema.invoiceItems.$inferInsert)[] = [];
  const discounts: (typeof schema.discounts.$inferInsert)[] = [];
  const payments: (typeof schema.payments.$inferInsert & { id: string; paidAt: Date })[] = [];
  const messages: (typeof schema.communications.$inferInsert)[] = [];

  function recordCondition(patientId: string, tooth: string, condition: (typeof schema.toothCondition.enumValues)[number], recordedAt: Date, by: Actor, record: { id: string; name: string } | null) {
    const key = `${patientId}|${tooth}`;
    const surfaces: Surface[] = SURFACE_CONDITIONS.includes(condition) ? ["O"] : [];
    chartHistory.push({
      patientId,
      tooth,
      condition,
      previousCondition: chart.get(key)?.condition ?? null,
      surfaces,
      notes: record?.name ?? null,
      treatmentRecordId: record?.id ?? null,
      recordedById: by.id,
      recordedAt,
    });
    chart.set(key, { patientId, tooth, condition, surfaces, notes: record?.name ?? null, updatedById: by.id, updatedAt: recordedAt });
  }

  /** Splits an invoice into payments: most settle at the counter, some later, large ones in instalments. */
  function pay(invoice: (typeof invoices)[number]) {
    const total = money(invoice.total);
    const parts: { amount: ReturnType<typeof money>; paidAt: Date }[] = [];
    const later = (days: number) => at(addDays(invoice.issueDate, days), opening + 30 * int(0, slots - 1));
    const half = money(Math.round(total.toNumber() / 1_000) * 500);
    if (total.greaterThanOrEqualTo(INSTALMENTS_FROM)) {
      const part = money(Math.round(total.toNumber() / 7_000) * 1_000);
      for (let i = 0, left = total; left.greaterThan(0); i++) {
        const amount = i === 0 ? part.times(2) : left.lessThan(part.times(1.5)) ? left : part;
        parts.push({ amount, paidAt: i === 0 ? invoice.at : later(i * 30 + int(-3, 3)) });
        left = left.minus(amount);
      }
    } else {
      const how = weighted([["now", 82], ["split", 9], ["later", 5], ["part", 2], ["unpaid", 2]]);
      if (how === "now") parts.push({ amount: total, paidAt: invoice.at });
      if (how === "split" || how === "part") parts.push({ amount: half, paidAt: invoice.at });
      if (how === "split") parts.push({ amount: total.minus(half), paidAt: later(int(7, 45)) });
      if (how === "later") parts.push({ amount: total, paidAt: later(int(4, 30)) });
    }
    const received = parts.filter((p) => p.amount.greaterThan(0) && p.paidAt <= now);
    for (const part of received) {
      const method = weighted(METHOD_MIX);
      payments.push({
        id: randomUUID(),
        invoiceId: invoice.id,
        patientId: invoice.patientId,
        amount: toDb(part.amount),
        method,
        reference: method === "cash" ? null : `DEMO-${int(100_000, 999_999)}`,
        paidAt: part.paidAt,
        receivedById: hina.id,
        createdAt: part.paidAt,
      });
    }
    const paid = sum(received.map((p) => p.amount));
    const paymentStatus = paymentState(total, paid);
    Object.assign(invoice, { amountPaid: toDb(paid), balance: toDb(paymentStatus.balance), status: paymentStatus.status });
  }

  /** What happened at a visit: the treatment, the chart, the invoice and its payments, sometimes a prescription. */
  function treat(patient: Patient, dentist: Actor, visit: (typeof visits)[number], procedures: string[], teeth: string[], finding: Course["finding"], planned: Map<string, string>, end: Date) {
    const lines = procedures.map((name) => {
      const treatment = treatmentNamed(name);
      const onTeeth = treatment.requiresTooth ? sortTeeth(teeth) : [];
      return { treatment, onTeeth, quantity: Math.max(1, onTeeth.length), unitPrice: String(DEMO_AMOUNTS[name]), recordId: randomUUID() };
    });
    if (finding && procedures.some((p) => p === "Consultation" || p === "Pediatric Dentistry")) for (const tooth of teeth) if (!chart.has(`${patient.id}|${tooth}`)) recordCondition(patient.id, tooth, finding, end, dentist, null);
    for (const line of lines) {
      records.push({
        id: line.recordId,
        patientId: patient.id,
        visitId: visit.id,
        dentistId: dentist.id,
        treatmentId: line.treatment.id,
        planItemId: planned.get(line.treatment.name) ?? null,
        performedOn: visit.visitDate,
        treatmentName: line.treatment.name,
        toothNumbers: line.onTeeth,
        clinicalObservations: chance(0.3) ? "Demo entry" : null,
        cost: toDb(money(line.unitPrice).times(line.quantity)),
        status: "completed",
        createdById: dentist.id,
        createdAt: end,
        updatedAt: end,
      });
      if (line.treatment.chartCondition) for (const tooth of line.onTeeth) recordCondition(patient.id, tooth, line.treatment.chartCondition, end, dentist, { id: line.recordId, name: line.treatment.name });
    }

    const discount: DiscountInput = chance(0.09) ? (chance(0.6) ? { kind: "percent", value: pick([5, 10, 15]) } : { kind: "fixed", value: 500 }) : null;
    const calc = calculateInvoice(lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, discount: null })), discount);
    const invoiceId = randomUUID();
    const invoice: (typeof invoices)[number] = {
      id: invoiceId,
      patientId: patient.id,
      visitId: visit.id,
      dentistId: dentist.id,
      issueDate: visit.visitDate,
      subtotal: toDb(calc.subtotal),
      itemDiscountTotal: toDb(calc.itemDiscountTotal),
      invoiceDiscountKind: discount?.kind ?? null,
      invoiceDiscountValue: discount ? toDb(money(discount.value)) : null,
      invoiceDiscountAmount: toDb(calc.invoiceDiscountAmount),
      total: toDb(calc.total),
      createdById: hina.id,
      createdAt: end,
      updatedAt: end,
      at: end,
    };
    invoices.push(invoice);
    lines.forEach((l, i) =>
      invoiceItems.push({
        invoiceId,
        treatmentId: l.treatment.id,
        treatmentRecordId: l.recordId,
        description: l.treatment.name,
        toothNumbers: l.onTeeth,
        quantity: l.quantity,
        unitPrice: toDb(money(l.unitPrice)),
        lineTotal: toDb(calc.lines[i].net),
        sortOrder: i,
      }),
    );
    if (discount) {
      discounts.push({
        invoiceId,
        patientId: patient.id,
        scope: "invoice",
        kind: discount.kind,
        value: toDb(money(discount.value)),
        amount: toDb(calc.invoiceDiscountAmount),
        description: "Invoice discount",
        reason: pick(DISCOUNT_REASONS),
        authorizedById: owner.id,
        createdById: hina.id,
        createdAt: end,
      });
    }
    pay(invoice);

    if (procedures.some((p) => p === "Tooth Extraction" || p === "Root Canal Treatment" || p === "Dental Implants") && chance(0.7)) {
      prescriptions.push({ id: randomUUID(), patientId: patient.id, visitId: visit.id, dentistId: dentist.id, issuedOn: visit.visitDate, advice: "Demo prescription, not medical advice.", createdById: dentist.id, createdAt: end, updatedAt: end, at: end });
    }
  }

  type Booking = { patient: Patient; dentist: Actor; date: string; minutes: number; procedures: string[]; teeth: string[]; finding?: Course["finding"]; planned?: Map<string, string>; walkIn?: boolean };

  /** Books a time and plays out what happened: past ones were treated, today's depend on the clock, later ones are waiting. */
  function book(b: Booking): { startsAt: Date; start: number } | null {
    const start = reserve(b.dentist.id, b.date, b.minutes);
    if (start === null) return null;
    const startsAt = at(b.date, start);
    const endsAt = at(b.date, start + b.minutes);
    const main = b.procedures[b.procedures.length - 1];
    const walkIn = !!b.walkIn && startsAt <= now;
    const bookedAt = walkIn ? new Date(startsAt.getTime() - 10 * 60_000) : new Date(Math.min(startsAt.getTime(), now.getTime()) - int(4, 9 * 24) * 3_600_000);
    const status =
      endsAt <= now ? "completed" : startsAt <= now ? "in_treatment" : b.date === today && startsAt.getTime() - now.getTime() < 40 * 60_000 ? "arrived" : chance(0.55) ? "confirmed" : "scheduled";
    const seen = status === "completed" || status === "in_treatment" || status === "arrived";
    const arrivedAt = new Date(Math.min(startsAt.getTime() - int(2, 12) * 60_000, now.getTime()));
    const appointmentId = randomUUID();
    appointments.push({
      id: appointmentId,
      patientId: b.patient.id,
      dentistId: b.dentist.id,
      treatmentId: treatmentNamed(main).id,
      startsAt,
      endsAt,
      status,
      source: walkIn ? "walk_in" : weighted([["phone", 50], ["whatsapp", 28], ["in_person", 22]]),
      confirmedAt: status !== "scheduled" && !walkIn ? new Date(Math.min(startsAt.getTime() - 20 * 3_600_000, now.getTime())) : null,
      arrivedAt: seen ? arrivedAt : null,
      startedAt: status === "completed" || status === "in_treatment" ? startsAt : null,
      completedAt: status === "completed" ? endsAt : null,
      createdById: hina.id,
      createdAt: bookedAt,
      updatedAt: status === "completed" ? endsAt : bookedAt,
    });
    if (seen) {
      const visit: (typeof visits)[number] = {
        id: randomUUID(),
        patientId: b.patient.id,
        appointmentId,
        dentistId: b.dentist.id,
        visitDate: b.date,
        checkInAt: arrivedAt,
        checkOutAt: status === "completed" ? endsAt : null,
        reason: main,
        status: status === "completed" ? "completed" : "in_progress",
        createdById: hina.id,
        createdAt: arrivedAt,
        updatedAt: status === "completed" ? endsAt : arrivedAt,
      };
      visits.push(visit);
      if (status === "completed") treat(b.patient, b.dentist, visit, b.procedures, b.teeth, b.finding, b.planned ?? new Map(), endsAt);
    }
    if (!walkIn && startsAt.getTime() - now.getTime() < 24 * 3_600_000 && chance(0.12)) {
      const sentAt = new Date(Math.min(startsAt.getTime() - 24 * 3_600_000, now.getTime()));
      messages.push({
        patientId: b.patient.id,
        channel: "whatsapp",
        purpose: "appointment_reminder",
        body: fillTemplate(settings.whatsappReminderTemplate, { patient: b.patient.fullName, clinic: settings.name, date: formatDate(b.date), time: formatClock(clockFromMinutes(start)), dentist: b.dentist.name, phone: settings.phone }),
        status: "logged",
        appointmentId,
        createdById: hina.id,
        createdAt: sentAt,
        sentAt,
      });
    }
    return { startsAt, start };
  }

  /** A booking that fell through before the patient came: cancelled, or a no-show. */
  function miss(patient: Patient, dentist: Actor, date: string, treatment: string) {
    const start = reserve(dentist.id, date, 30);
    if (start === null || at(date, start) >= now) return;
    const startsAt = at(date, start);
    const cancelled = chance(0.55);
    const createdAt = new Date(startsAt.getTime() - int(30, 160) * 3_600_000);
    const cancelledAt = new Date(startsAt.getTime() - int(3, 26) * 3_600_000);
    appointments.push({
      id: randomUUID(),
      patientId: patient.id,
      dentistId: dentist.id,
      treatmentId: treatmentNamed(treatment).id,
      startsAt,
      endsAt: at(date, start + 30),
      status: cancelled ? "cancelled" : "no_show",
      source: "phone",
      cancelledAt: cancelled ? cancelledAt : null,
      cancelReason: cancelled ? pick(CANCEL_REASONS) : null,
      createdById: hina.id,
      createdAt,
      updatedAt: cancelled ? cancelledAt : startsAt,
    });
  }

  const horizon = addDays(today, 14);
  function follow(patient: Patient, dentist: Actor, treatment: string, reason: string, seenOn: string, dueDate: string, booked: { startsAt: Date; start: number } | null, bookedFor: string) {
    const createdAt = at(seenOn, opening + 30 * int(2, slots - 1));
    const stale = !booked && dueDate < addDays(today, -35);
    const closedAt = new Date(Math.min(at(dueDate, opening + 60).getTime(), now.getTime()) - 3_600_000);
    followUps.push({
      id: randomUUID(),
      patientId: patient.id,
      dentistId: dentist.id,
      treatmentId: treatmentNamed(treatment).id,
      dueDate,
      reason,
      priority: weighted([["normal", 8], ["high", 2], ["low", 1]]),
      status: booked ? "completed" : stale ? "cancelled" : "pending",
      outcome: booked ? `Appointment booked for ${formatDate(bookedFor)} at ${formatClock(clockFromMinutes(booked.start))}` : null,
      notes: stale ? "Cancelled: the patient did not reply" : null,
      completedAt: booked ? closedAt : null,
      completedById: booked ? hina.id : null,
      cancelledAt: stale ? closedAt : null,
      createdById: dentist.id,
      createdAt: createdAt < now ? createdAt : now,
      updatedAt: booked || stale ? closedAt : createdAt,
    });
  }

  /** One patient's treatment course from its first visit until it is done, they stop coming, or it reaches the booking horizon. */
  function runCourse(patient: Patient, courseName: CourseName, startDate: string, firstVisit: boolean): string {
    const course: Course = COURSES[courseName];
    const dentist = patient.dentist;
    const pool = course.teeth ? [...course.teeth.from] : [];
    const teeth = course.teeth ? Array.from({ length: int(...course.teeth.count) }, () => pool.splice(int(0, pool.length - 1), 1)[0]) : [];

    const planned = new Map<string, string>();
    const planId = randomUUID();
    if (course.plan) {
      const items = [...new Set(course.steps.slice(1).flatMap((s) => s.procedures))].filter((p) => p !== "Orthodontic Follow-up" && p !== "Consultation");
      items.forEach((name, i) => {
        const id = randomUUID();
        const treatment = treatmentNamed(name);
        const onTeeth = treatment.requiresTooth ? sortTeeth(teeth) : [];
        planned.set(name, id);
        planItems.push({ id, planId, treatmentId: treatment.id, description: name, toothNumbers: onTeeth, estimatedCost: toDb(money(DEMO_AMOUNTS[name]).times(Math.max(1, onTeeth.length))), phase: i + 1, sortOrder: i, createdAt: at(startDate, opening + 60) });
      });
    }

    let date = startDate;
    let lastSeen = startDate;
    for (const [i, step] of course.steps.entries()) {
      if (i > 0) {
        const due = nextOpenDay(addDays(date, int(...step.after)));
        const reason = course.steps[i - 1].next;
        const last = course.steps[i - 1].procedures;
        const stops = chance(i === 1 ? 0.12 : 0.05);
        if (stops || due > horizon) {
          if (reason) follow(patient, dentist, last[last.length - 1], reason, date, due, null, due);
          break;
        }
        if (chance(0.13)) miss(patient, dentist, nextOpenDay(addDays(due, -int(1, Math.min(6, Math.max(1, step.after[0]))))), step.procedures[0]);
        const booked = book({ patient, dentist, date: due, minutes: step.minutes, procedures: step.procedures, teeth, finding: course.finding, planned });
        if (reason) follow(patient, dentist, last[last.length - 1], reason, date, due, booked, due);
        if (!booked) break;
        date = due;
      } else if (!book({ patient, dentist, date, minutes: step.minutes, procedures: step.procedures, teeth, finding: course.finding, planned, walkIn: firstVisit && chance(0.5) })) break;
      if (date <= today) lastSeen = date;
    }

    if (course.plan) {
      const done = new Set(records.filter((r) => r.planItemId).map((r) => r.planItemId));
      const mine = planItems.filter((i) => i.planId === planId);
      for (const item of mine) if (done.has(item.id)) item.status = "completed";
      const finished = mine.every((i) => i.status === "completed");
      const started = mine.some((i) => i.status === "completed");
      const proposedAt = at(startDate, opening + 60);
      plans.push({
        id: planId,
        patientId: patient.id,
        dentistId: dentist.id,
        title: course.plan,
        status: finished ? "completed" : started ? "in_progress" : chance(0.5) ? "accepted" : "proposed",
        acceptedAt: finished || started ? proposedAt : null,
        completedAt: finished ? at(lastSeen, opening + 120) : null,
        createdById: dentist.id,
        createdAt: proposedAt,
        updatedAt: at(lastSeen, opening + 120),
      });
    }
    return lastSeen;
  }

  for (const patient of patients) {
    const mix = patient.age < 14 ? CHILD_MIX : patient.age >= 55 ? SENIOR_MIX : ADULT_MIX;
    const first = nextOpenDay(patient.registrationDate) > today ? today : nextOpenDay(patient.registrationDate);
    if (chance(0.08)) miss(patient, patient.dentist, nextOpenDay(addDays(first, 3)), "Consultation");
    let last = runCourse(patient, weighted(mix), first, true);
    while (chance(0.42)) {
      const again = nextOpenDay(addDays(last, int(45, 190)));
      if (again > horizon) break;
      last = runCourse(patient, weighted(mix), again, false);
    }
  }

  // Keep today and the next two weeks believable: a full day today and a few bookings on each day after.
  for (let d = 0; d <= 13; d++) {
    const date = addDays(today, d);
    if (!settings.workingDays.includes(weekday(date))) continue;
    const target = d === 0 ? 9 : int(2, 6);
    const booked = () => appointments.filter((a) => toZoned(a.startsAt, tz).date === date && a.status !== "cancelled" && a.status !== "no_show");
    for (let tries = 0; booked().length < target && tries < 40; tries++) {
      const patient = pick(patients);
      if (booked().some((a) => a.patientId === patient.id)) continue;
      book({ patient, dentist: patient.dentist, date, minutes: 30, procedures: [patient.age < 14 ? "Pediatric Dentistry" : pick(["Consultation", "Scaling & Polishing"])], teeth: [] });
    }
  }
  // A dentist's leave, entered when some of those days were already booked, and a day on which the clinic stays closed.
  const daysOff: (typeof schema.daysOff.$inferInsert)[] = [
    { dentistId: maryam.id, fromDate: addDays(today, 9), toDate: addDays(today, 11), reason: "Annual leave", createdById: usman.id },
    { fromDate: addDays(today, 24), toDate: addDays(today, 24), reason: "Public holiday", createdById: usman.id },
  ];
  const upcoming = followUps.filter((f) => f.status === "pending" && f.dueDate > today).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  for (const followUp of upcoming.slice(0, 2)) followUp.dueDate = today;

  // One receipt taken twice and voided, and one invoice raised in error and voided, as they would appear in practice.
  const voidDate = addDays(today, -32);
  const doubled = payments.filter((p) => p.method === "cash" && toZoned(p.paidAt, tz).date <= voidDate).sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime())[0];
  payments.push({ ...doubled, id: randomUUID(), paidAt: new Date(doubled.paidAt.getTime() + 60_000), createdAt: new Date(doubled.paidAt.getTime() + 60_000), status: "void", voidedAt: new Date(doubled.paidAt.getTime() + 15 * 60_000), voidedById: owner.id, voidReason: "Entered twice" });
  const original = invoices.find((i) => i.id === doubled.invoiceId)!;
  const mistake: (typeof invoices)[number] = { ...original, id: randomUUID(), visitId: null, amountPaid: "0.00", balance: original.total, status: "void", voidedAt: new Date(original.at.getTime() + 40 * 60_000), voidedById: owner.id, voidReason: "Raised twice", at: new Date(original.at.getTime() + 30 * 60_000), createdAt: new Date(original.at.getTime() + 30 * 60_000) };
  invoices.push(mistake);
  for (const item of invoiceItems.filter((i) => i.invoiceId === original.id)) invoiceItems.push({ ...item, invoiceId: mistake.id, treatmentRecordId: null });

  /* ------------------------------------------------- expenses and inventory */

  const expenses: (typeof schema.expenses.$inferInsert & { id: string })[] = [];
  const cashFloat = money(15_000);
  const cashReceived = (day: string) => payments.filter((p) => p.status !== "void" && p.method === "cash" && toZoned(p.paidAt, tz).date === day).map((p) => p.amount);
  const cashSpent = (day: string) => expenses.filter((e) => e.paymentMethod === "cash" && e.expenseDate === day).map((e) => e.amount);
  /** The cash in the drawer in the evening of a day. */
  const inDrawer = (day: string) => cashFloat.plus(sum(cashReceived(day))).minus(sum(cashSpent(day)));
  const spend = (date: string, category: (typeof schema.expenseCategory.enumValues)[number], amount: number, description: string, paidTo: string | null, method: PaymentMethod = "bank_transfer") => {
    if (date > today) return;
    const recordedAt = new Date(Math.min(at(date, opening + 90).getTime(), now.getTime()));
    // The drawer keeps some change, so larger amounts are paid from the bank.
    const paymentMethod = method === "cash" && inDrawer(date).minus(amount).lessThan(1_000) ? "bank_transfer" : method;
    expenses.push({ id: randomUUID(), category, amount: toDb(money(amount)), expenseDate: date, description, paidTo, paymentMethod, recordedById: kamran.id, createdAt: recordedAt, updatedAt: recordedAt });
  };
  const round500 = (n: number) => Math.round(n / 500) * 500;
  for (let m = 13; m >= 0; m--) {
    const month = addMonths(startOfMonth(today), -m);
    const day = (n: number) => addDays(month, n - 1);
    const summer = [5, 6, 7, 8, 9].includes(Number(month.slice(5, 7)));
    spend(day(1), "rent", 60_000, "Clinic rent (demo)", "Demo landlord");
    spend(day(2), "salaries", 115_000, "Staff salaries (demo)", null);
    spend(day(5), "internet", 4_500, "Internet and phone (demo)", null, "card");
    spend(day(9), "electricity", round500((summer ? 27_000 : 15_000) + int(-2_500, 2_500)), "Electricity bill (demo)", null);
    spend(day(12), "utilities", round500(int(4_500, 7_500)), "Water and gas (demo)", null, "cash");
    spend(day(int(6, 10)), "dental_supplies", round500(int(9_000, 17_000)), "Consumables (demo)", "Demo Dental Supplies");
    spend(day(int(18, 24)), "dental_supplies", round500(int(6_000, 14_000)), "Consumables (demo)", "Sample Medical Traders", "cash");
    spend(day(int(13, 16)), "laboratory", round500(int(9_000, 21_000)), "Crown and denture lab work (demo)", "Demo Dental Laboratory");
    spend(day(int(24, 27)), "marketing", round500(int(4_000, 9_000)), "Social media posts (demo)", null, "card");
    if (m % 3 === 1) spend(day(int(14, 20)), "maintenance", round500(int(4_000, 12_000)), "Dental chair service (demo)", null, "cash");
    if (m === 7) spend(day(17), "equipment", 95_000, "Curing light and handpieces (demo)", "Demo Dental Supplies");
  }

  // The cash was counted each evening for the past two months; yesterday's count is still to be done.
  const closings: (typeof schema.dailyClosings.$inferInsert)[] = [];
  const closing = minutesOfDay(settings.closingTime);
  const surprises = new Map<number, [string, string | null]>([[9, ["-500", "Change given from the drawer, not recorded as an expense"]], [23, ["100", "Counted twice; a patient left the change"]], [41, ["-200", "Counted twice; no explanation found"]]]);
  for (let daysAgo = 60; daysAgo >= 2; daysAgo--) {
    const day = addDays(today, -daysAgo);
    if (!cashReceived(day).length && !cashSpent(day).length) continue;
    const expected = inDrawer(day);
    const [difference, notes] = surprises.get(daysAgo) ?? ["0", null];
    closings.push({ closingDate: day, openingCash: toDb(cashFloat), expectedCash: toDb(expected), countedCash: toDb(expected.plus(difference)), difference: toDb(money(difference)), notes, closedById: kamran.id, closedAt: at(day, closing + 20) });
  }

  const suppliers = ["Demo Dental Supplies", "Sample Medical Traders"].map((name, i) => ({ id: randomUUID(), name, phone: `0300-000002${i}`, address: "Karachi", createdAt: at(joined, 740) }));
  const stockItems: (typeof schema.inventory.$inferInsert)[] = [];
  const movements: (typeof schema.inventoryMovements.$inferInsert)[] = [];
  for (const item of DEMO_STOCK) {
    const itemId = randomUUID();
    const supplier = pick(suppliers);
    let balance = item.opening;
    let lastPurchaseDate: string | null = null;
    const start = addMonths(startOfMonth(today), -6);
    const move = (type: "adjustment_in" | "purchase" | "usage", quantity: number, date: string, notes: string | null) => {
      if (date > today || (type === "usage" && balance + quantity < 0)) return;
      balance += type === "adjustment_in" ? 0 : quantity;
      if (type === "purchase") lastPurchaseDate = date;
      movements.push({ itemId, type, quantity: toDb(money(quantity)), balanceAfter: toDb(money(balance)), unitCost: type === "purchase" ? toDb(money(item.cost)) : null, supplierId: type === "purchase" ? supplier.id : null, notes, createdById: usman.id, createdAt: new Date(Math.min(at(date, opening + 120).getTime(), now.getTime())) });
    };
    move("adjustment_in", item.opening, start, "Opening stock");
    for (let m = 0; m <= 6; m++) {
      const month = addMonths(start, m);
      if (m > 0) move("purchase", item.buys, addDays(month, 5), null);
      const uses = [8, 15, 22];
      for (const [i, d] of uses.entries()) move("usage", -Math.max(1, Math.round(item.monthlyUse / uses.length) + (i === 0 ? int(-1, 1) : 0)), addDays(month, d), null);
    }
    stockItems.push({ id: itemId, name: item.name, category: item.category, unit: item.unit, currentStock: toDb(money(balance)), minStock: toDb(money(item.min)), purchasePrice: toDb(money(item.cost)), supplierId: supplier.id, lastPurchaseDate, expiryDate: "expires" in item ? addDays(today, item.expires!) : null, createdAt: at(start, opening) });
  }

  /* -------------------------------------------------------------- lab work */

  const laboratory: typeof schema.suppliers.$inferInsert & { id: string } = { id: randomUUID(), name: "Demo Dental Laboratory", contactPerson: "Demo technician", phone: "0300-0000022", address: "Karachi", createdAt: at(joined, 740) };
  const labOrders: (typeof schema.labOrders.$inferInsert & { id: string; sentAt: Date })[] = [];
  function send(patientId: string, order: Pick<typeof schema.labOrders.$inferInsert, "work" | "toothNumbers" | "shade" | "sentOn" | "dueOn" | "receivedOn" | "fittedOn">) {
    const dentistId = patients.find((p) => p.id === patientId)!.dentist.id;
    const sentAt = at(order.sentOn, closing - 30);
    labOrders.push({ ...order, id: randomUUID(), patientId, dentistId, supplierId: laboratory.id, instructions: chance(0.4) ? "Demo instructions: check contacts and bite." : null, createdById: dentistId, createdAt: sentAt, updatedAt: sentAt, sentAt });
  }

  // Planned crowns, veneers and dentures were made between the visit before and the fitting.
  for (const item of planItems.filter((i) => LAB_WORK[i.description])) {
    const { patientId } = plans.find((p) => p.id === item.planId)!;
    const fitted = records.find((r) => r.planItemId === item.id)?.performedOn;
    const booked = appointments.find((a) => a.patientId === patientId && a.treatmentId === item.treatmentId && (a.status === "scheduled" || a.status === "confirmed" || a.status === "arrived"));
    const fitting = fitted ?? (booked ? toZoned(booked.startsAt, tz).date : followUps.find((f) => f.patientId === patientId && f.status === "pending" && FITTINGS.includes(f.reason))?.dueDate);
    if (!fitting) continue;
    const seen = visits.filter((v) => v.patientId === patientId && v.visitDate < fitting).map((v) => v.visitDate).sort();
    const sentOn = [seen[seen.length - 1], addDays(fitting, -14)].sort()[1];
    if (sentOn >= today) continue;
    const dueOn = [sentOn, addDays(fitting, -int(1, 3))].sort()[1];
    const shade = item.description === "Dentures" ? null : pick(["A1", "A2", "A3", "B2"]);
    send(patientId, { work: pick(LAB_WORK[item.description]), toothNumbers: item.toothNumbers, shade, sentOn, dueOn, receivedOn: fitted || dueOn < today ? dueOn : null, fittedOn: fitted ?? null });
  }
  for (const { work, sent, due, back } of OTHER_LAB_WORK) {
    const adults = new Set(patients.filter((p) => p.age >= 18 && !labOrders.some((o) => o.patientId === p.id)).map((p) => p.id));
    const visit = visits.filter((v) => v.visitDate <= addDays(today, sent) && adults.has(v.patientId)).sort((a, b) => b.visitDate.localeCompare(a.visitDate))[0];
    send(visit.patientId, { work, shade: null, sentOn: visit.visitDate, dueOn: addDays(today, due), receivedOn: back ? addDays(today, due) : null, fittedOn: null });
  }

  /* ----------------------------------------------------------------- write */

  await db.transaction(async (tx) => {
    await insertAll(tx, schema.staff, staffRows);
    await tx.insert(schema.doctors).values({ staffId: maryam.id, calendarColor: "#0E8A7B" });

    // Numbers are assigned by the database in insertion order, so everything goes in by date.
    const firstSeen = new Map<string, Date>();
    for (const a of appointments) if (!firstSeen.has(a.patientId) || a.createdAt! < firstSeen.get(a.patientId)!) firstSeen.set(a.patientId, a.createdAt!);
    const registeredAt = (p: Patient) => new Date(Math.min(at(p.registrationDate, opening + 10).getTime(), now.getTime()));
    const patientCodes = new Map<string, string>();
    for (const { age, dentist, ...row } of patients) {
      void age;
      void dentist;
      const [created] = await tx
        .insert(schema.patients)
        .values({ ...row, createdAt: registeredAt({ ...row, age, dentist }), updatedAt: registeredAt({ ...row, age, dentist }) })
        .returning({ code: schema.patients.patientCode });
      patientCodes.set(row.id, created.code);
    }
    await insertAll(tx, schema.patientMedicalHistory, medical);
    await insertAll(tx, schema.daysOff, daysOff);
    await insertAll(tx, schema.appointments, appointments);
    await insertAll(tx, schema.visits, visits);
    await tx.execute(sql`update appointments a set visit_id = v.id from visits v where v.appointment_id = a.id`);
    await insertAll(tx, schema.treatmentPlans, plans);
    await insertAll(tx, schema.treatmentPlanItems, planItems);
    await insertAll(tx, schema.treatmentRecords, records);
    await tx.execute(sql`update treatment_plan_items i set treatment_record_id = r.id from treatment_records r where r.plan_item_id = i.id`);
    await insertAll(tx, schema.dentalChartHistory, chartHistory);
    await insertAll(tx, schema.dentalCharts, [...chart.values()]);

    invoices.sort((a, b) => a.at.getTime() - b.at.getTime());
    const invoiceNumbers = new Map<string, string>();
    for (const { at: issuedAt, ...row } of invoices) {
      void issuedAt;
      const [created] = await tx.insert(schema.invoices).values(row).returning({ number: schema.invoices.invoiceNumber });
      invoiceNumbers.set(row.id, created.number);
    }
    await insertAll(tx, schema.invoiceItems, invoiceItems);
    await insertAll(tx, schema.discounts, discounts);
    payments.sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
    const receiptNumbers = new Map<string, string>();
    for (const row of payments) {
      const [created] = await tx.insert(schema.payments).values(row).returning({ number: schema.payments.receiptNumber });
      receiptNumbers.set(row.id, created.number);
    }
    await insertAll(tx, schema.followUps, followUps);
    prescriptions.sort((a, b) => a.at.getTime() - b.at.getTime());
    const rxNumbers = new Map<string, string>();
    for (const { at: issuedAt, ...row } of prescriptions) {
      void issuedAt;
      const [created] = await tx.insert(schema.prescriptions).values(row).returning({ number: schema.prescriptions.rxNumber });
      rxNumbers.set(row.id, created.number);
    }
    await insertAll(
      tx,
      schema.prescriptionItems,
      prescriptions.flatMap((p) => ["Sample tablet A", "Sample mouthwash B"].map((medicine, i) => ({ prescriptionId: p.id, medicine, dosage: "As directed", frequency: "As directed", duration: `${int(3, 7)} days`, sortOrder: i }))),
    );
    await insertAll(tx, schema.communications, messages);
    await insertAll(tx, schema.expenses, expenses);
    await insertAll(tx, schema.dailyClosings, closings);
    await insertAll(tx, schema.suppliers, [...suppliers, laboratory]);
    await insertAll(tx, schema.labOrders, labOrders);
    await insertAll(tx, schema.inventory, stockItems);
    await insertAll(tx, schema.inventoryMovements, movements);

    // The audit trail, worded as the application writes it, so timelines and recent activity read naturally.
    const label = (patientId: string) => {
      const p = patients.find((x) => x.id === patientId)!;
      return `${p.fullName} (${patientCodes.get(patientId)})`;
    };
    const by = (id: string | null | undefined): Actor => [owner, maryam, hina, kamran, usman].find((s) => s.id === id)!;
    const entry = (when: Date, actor: Actor, action: string, entityType: AuditRow["entityType"], entityId: string, patientId: string | null, summary: string): AuditRow => ({ at: when, staffId: actor.id, staffName: actor.name, action, entityType, entityId, patientId, summary });
    const log: AuditRow[] = [
      ...patients.map((p) => entry(registeredAt(p), hina, "patient.create", "patient", p.id, p.id, `Registered patient ${label(p.id)}`)),
      ...appointments.map((a) => {
        const when = toZoned(a.startsAt, tz);
        return entry(a.createdAt!, hina, "appointment.create", "appointment", a.id, a.patientId, `Booked ${label(a.patientId)} with ${by(a.dentistId).name} on ${formatDate(when.date)} at ${formatClock(when.time)}`);
      }),
      ...records.map((r) =>
        entry(r.createdAt!, by(r.dentistId), "treatment.record", "treatment_record", r.id, r.patientId, `Recorded ${r.treatmentName}${r.toothNumbers?.length ? ` on tooth ${r.toothNumbers.join(", ")}` : ""} (completed) for ${label(r.patientId)}`),
      ),
      ...invoices.map((i) => entry(i.at, hina, "invoice.create", "invoice", i.id, i.patientId, `Created invoice ${invoiceNumbers.get(i.id)} for ${label(i.patientId)}: ${formatMoney(i.total, currency)}`)),
      ...payments.map((p) =>
        entry(p.paidAt, hina, "payment.record", "payment", p.id, p.patientId, `Received ${formatMoney(p.amount, currency)} by ${paymentMethodLabels[p.method]} from ${label(p.patientId)} against ${invoiceNumbers.get(p.invoiceId)} — receipt ${receiptNumbers.get(p.id)}`),
      ),
      ...invoices.filter((i) => i.status === "void").map((i) => entry(i.voidedAt!, owner, "invoice.void", "invoice", i.id, i.patientId, `Voided invoice ${invoiceNumbers.get(i.id)} of ${formatMoney(i.total, currency)} — ${i.voidReason}`)),
      ...payments.filter((p) => p.status === "void").map((p) => entry(p.voidedAt!, owner, "payment.void", "payment", p.id, p.patientId, `Voided receipt ${receiptNumbers.get(p.id)} of ${formatMoney(p.amount, currency)} on ${invoiceNumbers.get(p.invoiceId)} — ${p.voidReason}`)),
      ...prescriptions.map((p) => entry(p.at, by(p.dentistId), "prescription.create", "prescription", p.id, p.patientId, `Issued prescription ${rxNumbers.get(p.id)} to ${label(p.patientId)}: Sample tablet A, Sample mouthwash B`)),
      ...labOrders.flatMap((o) => {
        const work = labWorkName({ work: o.work, toothNumbers: o.toothNumbers ?? [] }, "FDI");
        const name = patients.find((p) => p.id === o.patientId)!.fullName;
        const dentist = by(o.dentistId);
        return [
          entry(o.sentAt, dentist, "lab.create", "lab_order", o.id, o.patientId, `Ordered ${work} for ${label(o.patientId)} from ${laboratory.name}, due back ${formatDate(o.dueOn)}`),
          ...(o.receivedOn ? [entry(at(o.receivedOn, opening + 45), hina, "lab.receive", "lab_order", o.id, o.patientId, `Received ${work} for ${name} from ${laboratory.name}`)] : []),
          ...(o.fittedOn ? [entry(at(o.fittedOn, closing - 15), dentist, "lab.fit", "lab_order", o.id, o.patientId, `Fitted ${work} for ${name}`)] : []),
        ];
      }),
      ...expenses.map((e) => entry(e.createdAt!, kamran, "expense.create", "expense", e.id, null, `Recorded an expense: ${expenseCategoryLabels[e.category]}, ${formatMoney(e.amount, currency)} on ${formatDate(e.expenseDate)}: ${e.description}`)),
      ...closings.map((c) =>
        entry(c.closedAt!, kamran, "closing.close", "closing", c.closingDate, null, `Closed ${formatDate(c.closingDate)}: counted ${formatMoney(c.countedCash, currency)} in cash, ${describeDifference(c.difference, currency)}`),
      ),
    ];
    await insertAll(tx, schema.auditLogs, log.sort((a, b) => a.at!.getTime() - b.at!.getTime()));
  });

  // Reception has started on the recall list: a message, two calls, and a patient who will not be back.
  const { rows: unfinished } = await listRecall({ why: "treatment", page: 1 }, settings, today);
  const { rows: absent } = await listRecall({ why: "absent", page: 1 }, settings, today);
  const contacts = [
    { patient: unfinished.at(-1), day: -2, channel: "phone", body: "No answer, try again in the evening" },
    { patient: absent.at(-2), day: -6, channel: "phone", body: "Will call back after the holidays" },
    { patient: absent.at(-3), day: -9, channel: "whatsapp", body: fillTemplate(settings.whatsappRecallTemplate, { patient: absent.at(-3)?.fullName ?? "", clinic: settings.name, last_visit: formatDate(absent.at(-3)?.lastSeen), phone: settings.phone }) },
  ] as const;
  await db.transaction(async (tx) => {
    for (const { patient, day, channel, body } of contacts) {
      if (!patient) continue;
      const when = new Date(Math.min(at(nextOpenDay(addDays(today, day)), opening + 60).getTime(), now.getTime()));
      await tx.insert(schema.communications).values({ patientId: patient.id, channel, purpose: "recall", body, status: "logged", provider: channel === "whatsapp" ? "whatsapp_chat_link" : null, createdById: hina.id, createdAt: when });
      await tx.insert(schema.auditLogs).values({ at: when, staffId: hina.id, staffName: hina.name, action: "communication.log", entityType: "communication", patientId: patient.id, summary: `Contacted ${patient.fullName} by ${channel} (recall)` });
    }
  });
  const gone = absent.at(-1);
  if (gone) await markInactive(hina, gone.id, "Moved to another city");

  console.log(`Demo data added: ${patients.length} patients, ${appointments.length} appointments, ${records.length} treatments, ${invoices.length} invoices, ${payments.length} payments, ${expenses.length} expenses.`);
  console.log("\nDemo staff can sign in with these temporary passwords (shown only now; each must be changed at first sign-in):");
  team.forEach((member, i) => console.log(`  ${member.designation.padEnd(18)} ${member.email.padEnd(28)} ${passwords[i]}`));
  await pool.end();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
