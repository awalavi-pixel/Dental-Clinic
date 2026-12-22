import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addMonths } from "@/lib/dates";
import { archivePatient, findDuplicates, getPatient, getPatientStats, listNotes, addPatientNote, mergePatients, patientSchema, removePatientNote, restorePatient, updatePatient, medicalSchema } from "@/server/services/patients";
import { getInvoice } from "@/server/services/billing-reads";
import { bill, book, openClinic, pay, refusal, register, treat, treatmentId, value, type Clinic } from "../support/clinic";

let clinic: Clinic;
beforeAll(async () => {
  clinic = await openClinic();
});

describe("registration", () => {
  it("saves every detail and gives the patient an ID, a registration date and an empty medical history", async () => {
    const details = {
      fullName: "  Ayesha Khan ",
      gender: "female",
      dateOfBirth: "1991-04-23",
      phone: "0334-1112223",
      whatsapp: "+92 334 1112223",
      email: "ayesha@example.com",
      cnic: "42101-1234567-1",
      address: "House 7, Block 13",
      city: "Karachi",
      emergencyContactName: "Bilal Khan",
      emergencyContactPhone: "0300-7654321",
      emergencyContactRelation: "Husband",
      category: "vip",
      registrationSource: "whatsapp",
      assignedDentistId: clinic.dentist.id,
      internalNotes: "Prefers evenings",
    };
    // A CNIC typed without its dashes is saved with them.
    const { id, patientCode } = await register(clinic, { ...details, cnic: "4210112345671" }, { conditions: ["Diabetes"], allergies: "Penicillin" });
    expect(patientCode).toMatch(/^ADC-\d{6}$/);
    const saved = await getPatient(id);
    expect(saved).toMatchObject({ ...details, fullName: "Ayesha Khan", patientCode, registrationDate: clinic.today, status: "active", dentistName: "Dr. Test Dentist" });
    expect(saved?.medical).toMatchObject({ conditions: ["Diabetes"], allergies: "Penicillin" });
  });

  it("never gives two patients the same ID, even when many are registered at once", async () => {
    const made = await Promise.all(Array.from({ length: 40 }, (_, i) => register(clinic, { fullName: `Walk-in ${i}` })));
    const codes = made.map((p) => p.patientCode);
    expect(new Set(codes).size).toBe(40);
    const numbers = codes.map((code) => Number(code.slice(4))).sort((a, b) => a - b);
    expect(numbers.at(-1)! - numbers[0]).toBe(39);
  });

  it("takes the ID from the database only, and never changes it", async () => {
    const { id, patientCode } = await register(clinic);
    await expect(db.execute(sql`update patients set patient_code = 'ADC-000001' where id = ${id}`)).rejects.toThrow();
    await db.execute(sql`insert into patients (patient_code, full_name, phone, registration_date) values (${patientCode}, 'Second', '0300-0000000', ${clinic.today})`);
    expect(await value<string>(sql`select count(*) from patients where patient_code = ${patientCode}`)).toBe("1");
  });

  it("turns an age into an estimated date of birth and keeps it when the age is saved again", async () => {
    const { id } = await register(clinic, { fullName: "Age Only", ageYears: "35" });
    const first = await getPatient(id);
    expect(first).toMatchObject({ dobEstimated: true, dateOfBirth: addMonths(clinic.today, -35 * 12) });
    await db.execute(sql`update patients set date_of_birth = date_of_birth - 100 where id = ${id}`);
    const estimate = (await getPatient(id))!.dateOfBirth;
    const form = { ...first, dateOfBirth: null, ageYears: "35", fullName: "Age Only, Renamed" };
    await updatePatient(clinic.owner, id, patientSchema.parse(form), null, clinic.today);
    expect(await getPatient(id)).toMatchObject({ dateOfBirth: estimate, fullName: "Age Only, Renamed", dobEstimated: true });
  });

  it("refuses details that cannot be right", () => {
    const base = { fullName: "X", phone: "0300-1234567", registrationDate: clinic.today, category: "regular", registrationSource: "walk_in" };
    const wrong = [{ phone: "123" }, { fullName: " " }, { cnic: "42101" }, { email: "x@" }, { dateOfBirth: "2030-01-01" }, { ageYears: "150" }, { gender: "unknown" }, { registrationDate: "2026-13-01" }];
    for (const change of wrong) expect(patientSchema.safeParse({ ...base, ...change }).success, JSON.stringify(change)).toBe(false);
    expect(patientSchema.safeParse(base).success).toBe(true);
  });
});

describe("duplicates", () => {
  it("finds the same person by phone in any form, WhatsApp, email, CNIC or a similar name", async () => {
    const { id } = await register(clinic, { fullName: "Muhammad Bilal Ansari", phone: "0321-9998887", email: "bilal@example.com", cnic: "42201-7654321-9" });
    const reasons = async (probe: Parameters<typeof findDuplicates>[0]) => (await findDuplicates(probe)).find((d) => d.id === id)?.reasons;
    expect(await reasons({ phone: "+92 321 9998887" })).toEqual(["Same phone number"]);
    expect(await reasons({ whatsapp: "03219998887" })).toEqual(["Same phone number"]);
    expect(await reasons({ email: "Bilal@Example.com" })).toEqual(["Same email"]);
    expect(await reasons({ cnic: "4220176543219" })).toEqual(["Same CNIC"]);
    expect(await reasons({ fullName: "Mohammad Bilal Ansari" })).toEqual(["Similar name"]);
    expect(await reasons({ fullName: "Sana Mirza", phone: "0300-5550000" })).toBeUndefined();
    expect(await reasons({ phone: "0321-9998887", excludeId: id })).toBeUndefined();
  });

  it("merges two records without losing a visit, a payment or a rupee", async () => {
    const keep = await register(clinic, { fullName: "Sana Mirza" }, { conditions: ["Asthma"], allergies: "Latex" });
    const twin = await register(clinic, { fullName: "Sana Mirza", email: "sana@example.com", gender: "female" }, { conditions: ["Asthma", "Anaemia"], allergies: "Penicillin" });
    const friend = await register(clinic, { fullName: "Friend", referredByPatientId: twin.id });
    const filling = await treatmentId("Teeth Filling");
    const crown = await treatmentId("Dental Crowns");
    await treat(clinic, keep.id, { procedures: [{ treatmentId: crown, teeth: ["36"] }] });
    await treat(clinic, twin.id, { procedures: [{ treatmentId: filling, teeth: ["36"] }, { treatmentId: filling, teeth: ["11"] }] });
    const first = await bill(clinic, keep.id, { items: [{ unitPrice: "1000" }] });
    const second = await bill(clinic, twin.id, { items: [{ unitPrice: "2500.50" }] });
    await pay(clinic, twin.id, second, "500.25");
    await book(clinic, twin.id, { time: "15:00" });
    await addPatientNote(clinic.owner, twin.id, "Moved from paper card", false);

    await mergePatients(clinic.owner, keep.id, twin.id);

    expect(await getPatientStats(keep.id)).toMatchObject({ totalVisits: 2, treatments: 3, billed: "3500.50", paid: "500.25", outstanding: "3000.25", referrals: 1 });
    expect((await getInvoice(first))?.patientId).toBe(keep.id);
    expect((await getInvoice(second))?.patientId).toBe(keep.id);
    const kept = await getPatient(keep.id);
    expect(kept).toMatchObject({ email: "sana@example.com", gender: "female" });
    expect(kept?.medical).toMatchObject({ conditions: ["Asthma", "Anaemia"], allergies: "Latex\nPenicillin" });
    expect((await listNotes(keep.id)).map((n) => n.body)).toEqual(["Moved from paper card"]);
    expect(await getPatient(friend.id)).toMatchObject({ referredByPatientId: keep.id });
    // The kept record's own finding for a tooth stays; teeth only the other record knew are added.
    const { rows: chart } = await db.execute(sql`select tooth, condition from dental_charts where patient_id = ${keep.id} order by tooth`);
    expect(chart).toEqual([{ tooth: "11", condition: "filled" }, { tooth: "36", condition: "crown" }]);

    const old = await getPatient(twin.id);
    expect(old?.mergedInto).toMatchObject({ id: keep.id });
    expect(await refusal(restorePatient(clinic.owner, twin.id))).toMatch(/merged into another patient/);
    expect(await refusal(mergePatients(clinic.owner, keep.id, twin.id))).toMatch(/must exist and be active/);
    expect(await refusal(mergePatients(clinic.owner, keep.id, keep.id))).toMatch(/two different patients/);
  });
});

describe("changes and removal", () => {
  it("records what changed, from what to what, and nothing when nothing did", async () => {
    const { id } = await register(clinic, { fullName: "Usman Ali", phone: "0300-1111111" });
    const saved = await getPatient(id);
    const edited = patientSchema.parse({ ...saved, phone: "0300-2222222" });
    await updatePatient(clinic.owner, id, edited, null, clinic.today);
    await updatePatient(clinic.owner, id, edited, null, clinic.today);
    const { rows } = await db.execute(sql`select summary, changes, staff_name from audit_logs where patient_id = ${id} and action = 'patient.update'`);
    expect(rows).toEqual([{ summary: expect.stringContaining("phone"), changes: { phone: { from: "0300-1111111", to: "0300-2222222" } }, staff_name: "Dr. Test Owner" }]);
  });

  it("keeps the medical history and logs its changes", async () => {
    const { id } = await register(clinic, {}, { conditions: ["Hypertension"] });
    const details = patientSchema.parse(await getPatient(id));
    await updatePatient(clinic.dentist, id, details, medicalSchema.parse({ conditions: ["Hypertension", "Diabetes"], bloodGroup: "B+" }), clinic.today);
    expect((await getPatient(id))?.medical).toMatchObject({ conditions: ["Hypertension", "Diabetes"], bloodGroup: "B+" });
    expect(await value(sql`select changes->'conditions'->'to' from audit_logs where patient_id = ${id} and action = 'patient.medical_update'`)).toEqual(["Hypertension", "Diabetes"]);
  });

  it("archives instead of deleting, blocks new work on the record, and restores it whole", async () => {
    const { id } = await register(clinic, { fullName: "Archived Person" });
    const invoice = await bill(clinic, id, { items: [{ unitPrice: "900" }] });
    await archivePatient(clinic.owner, id, "Moved to another city");
    expect(await refusal(bill(clinic, id, { items: [{ unitPrice: "1" }] }))).toMatch(/archived/);
    expect(await refusal(book(clinic, id, { time: "18:00" }))).toMatch(/archived/);
    expect(await refusal(pay(clinic, id, invoice, "10"))).toMatch(/archived/);
    expect(await value(sql`select delete_reason from patients where id = ${id}`)).toBe("Moved to another city");
    await restorePatient(clinic.owner, id);
    expect(await getPatientStats(id)).toMatchObject({ billed: "900.00", outstanding: "900.00" });
    await pay(clinic, id, invoice, "900");
  });

  it("keeps a removed note in the audit log", async () => {
    const { id } = await register(clinic);
    await addPatientNote(clinic.owner, id, "Call after 5 PM", true);
    const [note] = await listNotes(id);
    await removePatientNote(clinic.owner, note.id);
    expect(await listNotes(id)).toEqual([]);
    expect(await value(sql`select changes->>'body' from audit_logs where patient_id = ${id} and action = 'patient.note_remove'`)).toBe("Call after 5 PM");
  });
});
