import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, type Transaction } from "@/lib/db";
import { appointments, doctors, labOrders, patients, staff, suppliers } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { formatDate, rangeToUtc, type DateString } from "@/lib/dates";
import { labWorkName } from "@/lib/lab";
import { isTooth, sortTeeth } from "@/lib/teeth";
import { optionalDate, optionalText, requiredDate, requiredText, uuid } from "@/lib/validation";
import { audit, diff } from "./audit";
import { requireActiveSupplier } from "./inventory";
import { hasWords, identifiesPatient } from "./matching";
import { requireActivePatient } from "./patients";
import { isOpenTo, requireOpenRecord, type RecordActor, type RecordReader } from "./record-access";
import { requireDentist } from "./staff";
import { claimSubmission } from "./submissions";

/**
 * Work made by a dental laboratory, from the day it is sent until it is fitted. What the laboratory charges is
 * not kept here: its bill is an expense like any other, so the money is counted once.
 */

/* -------------------------------------------------------------- validation */

const details = {
  dentistId: uuid("Select the dentist"),
  supplierId: uuid("Select the laboratory"),
  work: requiredText(200, "Enter what the laboratory makes"),
  teeth: z.array(z.string().refine(isTooth, "Unknown tooth")).max(32),
  shade: optionalText(50),
  instructions: optionalText(4000),
  sentOn: requiredDate("Enter the day it is sent"),
  dueOn: requiredDate("Enter when it should be back"),
};

const returnsAfterSending = (o: { sentOn: string; dueOn: string }) => o.dueOn >= o.sentOn;
const RETURNS_TOO_EARLY = { path: ["dueOn"], error: "Before the day it is sent" };

export const newLabOrderSchema = z.object({ patientId: uuid("Select the patient"), ...details }).refine(returnsAfterSending, RETURNS_TOO_EARLY);
export type NewLabOrderInput = z.infer<typeof newLabOrderSchema>;
export type NewLabOrderFormInput = z.input<typeof newLabOrderSchema>;

/** Every detail can be corrected later, also the days it came back and was fitted. */
export const labOrderEditSchema = z
  .object({ ...details, receivedOn: optionalDate(), fittedOn: optionalDate() })
  .refine(returnsAfterSending, RETURNS_TOO_EARLY)
  .refine((o) => !o.receivedOn || o.receivedOn >= o.sentOn, { path: ["receivedOn"], error: "Before the day it was sent" })
  .refine((o) => !o.fittedOn || o.receivedOn, { path: ["receivedOn"], error: "Enter when it came back; it was fitted after that" })
  .refine((o) => !o.fittedOn || !o.receivedOn || o.fittedOn >= o.receivedOn, { path: ["fittedOn"], error: "Before the day it came back" });
export type LabOrderEditInput = z.infer<typeof labOrderEditSchema>;
export type LabOrderEditFormInput = z.input<typeof labOrderEditSchema>;

export const sendBackSchema = z.object({
  correction: requiredText(500, "Write what the laboratory should correct"),
  dueOn: requiredDate("Enter when it should be back"),
});
export type SendBackInput = z.infer<typeof sendBackSchema>;

export const labCancelReasonSchema = requiredText(500, "Give the reason for cancelling the order");

/* ------------------------------------------------------------------ writes */

const NOT_YET = "This day has not come yet";

function columnsOf({ dentistId, supplierId, work, teeth, shade, instructions, sentOn, dueOn }: Omit<NewLabOrderInput, "patientId">) {
  return { dentistId, supplierId, work, toothNumbers: sortTeeth(teeth), shade, instructions, sentOn, dueOn };
}

export async function createLabOrder(actor: RecordActor, input: NewLabOrderInput, today: DateString, submissionId: string): Promise<{ id: string }> {
  if (input.sentOn > today) throw new UserError(NOT_YET, "sentOn");
  return db.transaction(async (tx) => {
    await claimSubmission(tx, submissionId);
    const patient = await requireActivePatient(tx, input.patientId);
    await requireOpenRecord(tx, actor, input.patientId);
    await requireDentist(tx, input.dentistId);
    const laboratory = await requireActiveSupplier(tx, input.supplierId);
    const values = columnsOf(input);
    const [row] = await tx
      .insert(labOrders)
      .values({ ...values, patientId: input.patientId, createdById: actor.id })
      .returning({ id: labOrders.id });
    await audit(tx, actor, {
      action: "lab.create",
      entityType: "lab_order",
      entityId: row.id,
      patientId: input.patientId,
      summary: `Ordered ${labWorkName(values, "FDI")} for ${patient.name} (${patient.code}) from ${laboratory}, due back ${formatDate(input.dueOn)}`,
    });
    return row;
  });
}

/** Locks an order that was not cancelled, on the file of a patient whose record is open to the person. */
async function lockOrder(tx: Transaction, actor: RecordActor, id: string) {
  const [row] = await tx
    .select({ order: labOrders, patientName: patients.fullName, laboratory: suppliers.name })
    .from(labOrders)
    .innerJoin(patients, eq(patients.id, labOrders.patientId))
    .innerJoin(suppliers, eq(suppliers.id, labOrders.supplierId))
    .where(eq(labOrders.id, id))
    .for("update", { of: labOrders });
  if (!row) throw new UserError("The lab order was not found.");
  await requireOpenRecord(tx, actor, row.order.patientId);
  if (row.order.cancelledAt) throw new UserError("This lab order was cancelled.");
  return { ...row, name: labWorkName(row.order, "FDI") };
}

export async function updateLabOrder(actor: RecordActor, id: string, input: LabOrderEditInput, today: DateString): Promise<void> {
  for (const day of ["sentOn", "receivedOn", "fittedOn"] as const) if (input[day] && input[day] > today) throw new UserError(NOT_YET, day);
  await db.transaction(async (tx) => {
    const { order, patientName } = await lockOrder(tx, actor, id);
    if (input.dentistId !== order.dentistId) await requireDentist(tx, input.dentistId);
    if (input.supplierId !== order.supplierId) await requireActiveSupplier(tx, input.supplierId);
    const after = { ...columnsOf(input), receivedOn: input.receivedOn, fittedOn: input.fittedOn };
    const changes = diff<typeof after>(order, after);
    if (!Object.keys(changes).length) return;
    await tx.update(labOrders).set(after).where(eq(labOrders.id, id));
    await audit(tx, actor, {
      action: "lab.update",
      entityType: "lab_order",
      entityId: id,
      patientId: order.patientId,
      summary: `Changed the lab order for ${patientName}: ${labWorkName(after, "FDI")}`,
      changes,
    });
  });
}

/** The laboratory returned the work today. */
export async function receiveLabOrder(actor: RecordActor, id: string, today: DateString): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, patientName, laboratory, name } = await lockOrder(tx, actor, id);
    if (order.receivedOn) throw new UserError("This work is already back from the laboratory.");
    await tx.update(labOrders).set({ receivedOn: today }).where(eq(labOrders.id, id));
    await audit(tx, actor, {
      action: "lab.receive",
      entityType: "lab_order",
      entityId: id,
      patientId: order.patientId,
      summary: `Received ${name} for ${patientName} from ${laboratory}`,
    });
  });
}

/** Notes, inside the caller's transaction, that work which is back was fitted on this day; for `patientId` when a visit is recorded. */
export async function fitLabWork(tx: Transaction, actor: RecordActor, id: string, day: DateString, patientId?: string): Promise<void> {
  const { order, patientName, name } = await lockOrder(tx, actor, id);
  if (patientId && order.patientId !== patientId) throw new UserError("The lab order was not found for this patient.");
  if (order.fittedOn) throw new UserError(`Already marked as fitted: ${name}.`);
  if (!order.receivedOn) throw new UserError(`Not back from the laboratory yet: ${name}.`);
  if (day < order.receivedOn) throw new UserError(`${name} came back on ${formatDate(order.receivedOn)}, after this treatment.`);
  await tx.update(labOrders).set({ fittedOn: day }).where(eq(labOrders.id, id));
  await audit(tx, actor, {
    action: "lab.fit",
    entityType: "lab_order",
    entityId: id,
    patientId: order.patientId,
    summary: `Fitted ${name} for ${patientName}`,
  });
}

export async function fitLabOrder(actor: RecordActor, id: string, today: DateString): Promise<void> {
  await db.transaction((tx) => fitLabWork(tx, actor, id, today));
}

/** Work that does not fit goes to the laboratory again; what to correct joins the instructions, and so the next slip. */
export async function sendBackLabOrder(actor: RecordActor, id: string, input: SendBackInput, today: DateString): Promise<void> {
  if (input.dueOn < today) throw new UserError("Before today", "dueOn");
  await db.transaction(async (tx) => {
    const { order, patientName, laboratory, name } = await lockOrder(tx, actor, id);
    if (!order.receivedOn || order.fittedOn) throw new UserError("Only work that is back and not fitted yet can be sent to the laboratory again.");
    const instructions = [order.instructions, `Sent back ${formatDate(today)}: ${input.correction}`].filter(Boolean).join("\n");
    await tx.update(labOrders).set({ sentOn: today, dueOn: input.dueOn, receivedOn: null, instructions }).where(eq(labOrders.id, id));
    await audit(tx, actor, {
      action: "lab.send_back",
      entityType: "lab_order",
      entityId: id,
      patientId: order.patientId,
      summary: `Sent ${name} for ${patientName} back to ${laboratory}, due ${formatDate(input.dueOn)}: ${input.correction}`,
    });
  });
}

export async function cancelLabOrder(actor: RecordActor, id: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, patientName, laboratory, name } = await lockOrder(tx, actor, id);
    if (order.fittedOn) throw new UserError("This work was already fitted.");
    await tx.update(labOrders).set({ cancelledAt: new Date(), cancelReason: reason }).where(eq(labOrders.id, id));
    await audit(tx, actor, {
      action: "lab.cancel",
      entityType: "lab_order",
      entityId: id,
      patientId: order.patientId,
      summary: `Cancelled ${name} for ${patientName} at ${laboratory}: ${reason}`,
    });
  });
}

/* ------------------------------------------------------------------- reads */

export const LAB_VIEWS = ["attention", "at_lab", "back", "finished"] as const;
export type LabView = (typeof LAB_VIEWS)[number];
export const LAB_PAGE_SIZE = 50;

export type LabFilters = { view: LabView; q?: string; supplierId?: string; dentistId?: string; page: number };

/** The clinic's day, for what is late and which visits are still to come. */
type Day = { today: DateString; timeZone: string };

/** The patient's next visit, counting one that is taking place today. */
const nextVisit = ({ today, timeZone }: Day) =>
  db
    .select({ id: appointments.id, startsAt: appointments.startsAt })
    .from(appointments)
    .where(
      and(
        eq(appointments.patientId, labOrders.patientId),
        gte(appointments.startsAt, rangeToUtc(today, today, timeZone).start),
        inArray(appointments.status, ["scheduled", "confirmed", "arrived", "in_treatment"]),
      ),
    )
    .orderBy(asc(appointments.startsAt))
    .limit(1)
    .as("next_visit");

const orderColumns = {
  id: labOrders.id,
  patientId: labOrders.patientId,
  work: labOrders.work,
  toothNumbers: labOrders.toothNumbers,
  shade: labOrders.shade,
  instructions: labOrders.instructions,
  dentistId: labOrders.dentistId,
  dentistName: staff.fullName,
  supplierId: labOrders.supplierId,
  laboratory: suppliers.name,
  laboratoryPhone: suppliers.phone,
  sentOn: labOrders.sentOn,
  dueOn: labOrders.dueOn,
  receivedOn: labOrders.receivedOn,
  fittedOn: labOrders.fittedOn,
  cancelledAt: labOrders.cancelledAt,
  cancelReason: labOrders.cancelReason,
};

const isOpen = and(isNull(labOrders.fittedOn), isNull(labOrders.cancelledAt))!;
const atLab = and(isOpen, isNull(labOrders.receivedOn))!;
const isBack = and(isOpen, isNotNull(labOrders.receivedOn))!;

const ORDER: Record<LabView, SQL[]> = {
  attention: [sql`coalesce(${labOrders.receivedOn}, ${labOrders.dueOn})`],
  at_lab: [asc(labOrders.dueOn)],
  back: [asc(labOrders.receivedOn)],
  finished: [desc(sql`coalesce(${labOrders.fittedOn}, ${labOrders.cancelledAt}::date)`)],
};

export async function listLabOrders(filters: LabFilters, reader: RecordReader, day: Day) {
  const next = nextVisit(day);
  const inView: Record<LabView, SQL> = {
    attention: or(and(atLab, lt(labOrders.dueOn, day.today)), and(isBack, isNull(next.id)))!,
    at_lab: atLab,
    back: isBack,
    finished: or(isNotNull(labOrders.fittedOn), isNotNull(labOrders.cancelledAt))!,
  };
  const where = and(
    isNull(patients.deletedAt),
    isOpenTo(reader, labOrders.patientId),
    inView[filters.view],
    filters.q ? or(identifiesPatient(filters.q), hasWords(labOrders.work, filters.q)) : undefined,
    filters.supplierId ? eq(labOrders.supplierId, filters.supplierId) : undefined,
    filters.dentistId ? eq(labOrders.dentistId, filters.dentistId) : undefined,
  );
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        ...orderColumns,
        patientName: patients.fullName,
        patientCode: patients.patientCode,
        phone: patients.phone,
        whatsapp: patients.whatsapp,
        nextVisitId: next.id,
        nextVisitAt: next.startsAt,
      })
      .from(labOrders)
      .innerJoin(patients, eq(patients.id, labOrders.patientId))
      .innerJoin(staff, eq(staff.id, labOrders.dentistId))
      .innerJoin(suppliers, eq(suppliers.id, labOrders.supplierId))
      .leftJoinLateral(next, sql`true`)
      .where(where)
      .orderBy(...ORDER[filters.view], asc(labOrders.id))
      .limit(LAB_PAGE_SIZE)
      .offset((filters.page - 1) * LAB_PAGE_SIZE),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(labOrders)
      .innerJoin(patients, eq(patients.id, labOrders.patientId))
      .leftJoinLateral(next, sql`true`)
      .where(where),
  ]);
  return { rows, total };
}

export type LabOrderRow = Awaited<ReturnType<typeof listLabOrders>>["rows"][number];

/** How much is out, how much of it is late, what is back, and how much of that waits for a visit to be booked. */
export async function labSummary(reader: RecordReader, day: Day) {
  const next = nextVisit(day);
  const [row] = await db
    .select({
      atLab: sql<number>`count(*) filter (where ${labOrders.receivedOn} is null)::int`,
      late: sql<number>`count(*) filter (where ${labOrders.receivedOn} is null and ${labOrders.dueOn} < ${day.today})::int`,
      back: sql<number>`count(*) filter (where ${labOrders.receivedOn} is not null)::int`,
      toBook: sql<number>`count(*) filter (where ${labOrders.receivedOn} is not null and ${next.id} is null)::int`,
    })
    .from(labOrders)
    .innerJoin(patients, eq(patients.id, labOrders.patientId))
    .leftJoinLateral(next, sql`true`)
    .where(and(isNull(patients.deletedAt), isOpenTo(reader, labOrders.patientId), isOpen));
  return row;
}

/** One order with its patient, dentist and laboratory, for its page and its printed slip. */
export async function getLabOrder(id: string, day: Day) {
  const next = nextVisit(day);
  const [row] = await db
    .select({
      ...orderColumns,
      dentistQualification: doctors.qualification,
      dentistRegistration: doctors.registrationNumber,
      laboratoryContact: suppliers.contactPerson,
      createdAt: labOrders.createdAt,
      patient: {
        fullName: patients.fullName,
        patientCode: patients.patientCode,
        phone: patients.phone,
        whatsapp: patients.whatsapp,
        dateOfBirth: patients.dateOfBirth,
        gender: patients.gender,
        deletedAt: patients.deletedAt,
      },
      nextVisitId: next.id,
      nextVisitAt: next.startsAt,
    })
    .from(labOrders)
    .innerJoin(patients, eq(patients.id, labOrders.patientId))
    .innerJoin(staff, eq(staff.id, labOrders.dentistId))
    .leftJoin(doctors, eq(doctors.staffId, labOrders.dentistId))
    .innerJoin(suppliers, eq(suppliers.id, labOrders.supplierId))
    .leftJoinLateral(next, sql`true`)
    .where(eq(labOrders.id, id));
  return row ?? null;
}

export type LabOrderDetail = NonNullable<Awaited<ReturnType<typeof getLabOrder>>>;

/** A patient's lab work: what is still open first, then the rest, most recent first. */
export async function listPatientLabOrders(patientId: string) {
  return db
    .select(orderColumns)
    .from(labOrders)
    .innerJoin(staff, eq(staff.id, labOrders.dentistId))
    .innerJoin(suppliers, eq(suppliers.id, labOrders.supplierId))
    .where(eq(labOrders.patientId, patientId))
    .orderBy(desc(isOpen), desc(labOrders.sentOn), desc(labOrders.createdAt));
}

export type PatientLabOrder = Awaited<ReturnType<typeof listPatientLabOrders>>[number];

/** The laboratory of the last order, as the likely one for the next. */
export async function lastLaboratory(): Promise<string | null> {
  const [row] = await db.select({ id: labOrders.supplierId }).from(labOrders).orderBy(desc(labOrders.createdAt)).limit(1);
  return row?.id ?? null;
}
