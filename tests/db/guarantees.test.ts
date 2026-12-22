import { is, sql } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import { db } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import { toothUpdateSchema, updateTooth } from "@/server/services/dental-chart";
import { createItem, newItemSchema } from "@/server/services/inventory";
import { bill, book, openClinic, pay, refusal, register, value, type Clinic } from "../support/clinic";

/** What the database itself refuses, whatever program or person writes to it. */

let clinic: Clinic;
let patientId: string;
let invoiceId: string;

beforeAll(async () => {
  clinic = await openClinic();
  patientId = (await register(clinic)).id;
  invoiceId = await bill(clinic, patientId, { items: [{ unitPrice: "1000" }] });
  await pay(clinic, patientId, invoiceId, "400");
  await book(clinic, patientId);
  await updateTooth(clinic.dentist, patientId, toothUpdateSchema.parse({ tooth: "36", finding: { condition: "decayed", surfaces: [], notes: "" }, planned: null }), clinic.settings);
  await createItem(clinic.owner, newItemSchema.parse({ name: "Gloves", category: "Disposables", unit: "box", minStock: "0", openingStock: "4" }));
});

/** The database's own message, from below the error the query builder throws. */
async function databaseError(statement: ReturnType<typeof sql>): Promise<string> {
  try {
    await db.execute(statement);
  } catch (error) {
    return String((error as Error).cause);
  }
  throw new Error("The database accepted it.");
}

describe("row level security", () => {
  it("is on for every table, without a single policy that would let another role in", async () => {
    const { rows } = await db.execute<{ name: string; secured: boolean }>(sql`select c.relname as name, c.relrowsecurity as secured from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`);
    expect(rows.length).toBeGreaterThan(25);
    expect(rows.filter((r) => !r.secured).map((r) => r.name)).toEqual([]);
    expect(await value(sql`select count(*) from pg_policies where schemaname = 'public'`)).toBe("0");
    expect(await value(sql`select count(*) from information_schema.role_table_grants where table_schema = 'public' and grantee = 'PUBLIC'`)).toBe("0");
  });
});

describe("indexes", () => {
  it("has every index the schema asks for", async () => {
    const wanted = Object.values(schema)
      .filter((table) => is(table, PgTable))
      .flatMap((table) => getTableConfig(table).indexes.map((index) => index.config.name));
    const { rows } = await db.execute<{ indexname: string }>(sql`select indexname from pg_indexes where schemaname = 'public'`);
    const present = new Set(rows.map((r) => r.indexname));
    expect(wanted.length).toBeGreaterThan(50);
    expect(wanted.filter((name) => !present.has(name!))).toEqual([]);
  });
});

describe("records that may not change", () => {
  it.each([
    ["a payment's amount", sql`update payments set amount = 1`, /Column payments.amount cannot be changed/],
    ["a payment's method", sql`update payments set method = 'card'`, /Column payments.method cannot be changed/],
    ["a receipt number", sql`update payments set receipt_number = 'RCP-999999'`, /cannot be changed/],
    ["an invoice number", sql`update invoices set invoice_number = 'INV-999999'`, /cannot be changed/],
    ["a patient ID", sql`update patients set patient_code = 'ADC-999999'`, /cannot be changed/],
    ["the history of a tooth", sql`update dental_chart_history set condition = 'healthy'`, /cannot be changed/],
    ["the audit log", sql`update audit_logs set summary = 'Nothing happened'`, /part of the audit trail/],
    ["a stock movement", sql`update inventory_movements set quantity = 1`, /part of the audit trail/],
  ])("keeps %s", async (_what, statement, message) => {
    expect(await databaseError(statement)).toMatch(message);
  });

  it.each(["payments", "audit_logs", "inventory_movements", "dental_chart_history"])("never deletes from %s", async (table) => {
    expect(await databaseError(sql`delete from ${sql.identifier(table)}`)).toMatch(/part of the audit trail/);
  });

  it("does not let a patient with records disappear", async () => {
    expect(await databaseError(sql`delete from patients where id = ${patientId}`)).toMatch(/violates foreign key constraint|part of the audit trail/);
    expect(await databaseError(sql`delete from invoices where id = ${invoiceId}`)).toMatch(/violates foreign key constraint|part of the audit trail/);
  });
});

describe("values that cannot be right", () => {
  it.each([
    ["a payment of nothing", sql`insert into payments (receipt_number, invoice_id, patient_id, amount, method, paid_at) select 'x', id, patient_id, 0, 'cash', now() from invoices limit 1`],
    ["an invoice paid beyond its total", sql`update invoices set amount_paid = total + 1`],
    ["an invoice whose balance does not add up", sql`update invoices set balance = balance + 1`],
    ["an appointment that ends before it starts", sql`update appointments set ends_at = starts_at - interval '1 minute'`],
    ["sign-in without a password", sql`update staff set login_enabled = true, password_hash = null`],
  ])("refuses %s", async (_what, statement) => {
    expect(await databaseError(statement)).toMatch(/violates check constraint|cannot insert a non-DEFAULT|can only be updated to DEFAULT/);
  });

  it("refuses to book a dentist twice at the same time, also around the application", async () => {
    const copy = (shift: string, status = "scheduled") => sql`
      insert into appointments (patient_id, dentist_id, starts_at, ends_at, status, source)
      select patient_id, dentist_id, starts_at + ${shift}::interval, ends_at + ${shift}::interval, ${status}, source from appointments order by created_at limit 1`;
    expect(await databaseError(copy("15 minutes"))).toMatch(/appointments_no_double_booking/);
    expect(await refusal(db.execute(copy("15 minutes")))).toMatch(/already has an appointment/);
    await db.execute(copy("30 minutes"));
    await db.execute(copy("15 minutes", "cancelled"));
  });

  it("gives every record its number, whatever number is asked for", async () => {
    await db.execute(sql`insert into patients (patient_code, full_name, phone, registration_date) values ('ADC-000001', 'Raw Insert', '0300-0000000', ${addDays(clinic.today, 0)})`);
    expect(await value(sql`select patient_code from patients where full_name = 'Raw Insert'`)).toMatch(/^ADC-\d{6}$/);
    expect(await value(sql`select count(*) from patients where patient_code = 'ADC-000001'`)).toBe("1");
  });
});
