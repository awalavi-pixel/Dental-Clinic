/**
 * Database schema for ARFEEN DENTAL CARE.
 *
 * Conventions
 * - Money is numeric(14,2) and is read as a string; all arithmetic uses decimal.js (src/lib/money.ts).
 * - Human-readable numbers (patient code, invoice, receipt, prescription) are assigned by database
 *   triggers (drizzle/0001_functions_triggers.sql). The column default '' is overwritten on insert, and
 *   the codes are immutable afterwards.
 * - Patient, financial and clinical records use soft deletion (deleted_at) or voiding; payments and
 *   audit logs can never be deleted (enforced by triggers).
 */
import { sql } from "drizzle-orm";
import type { AuditEntity } from "../audit";
import type { UploadType } from "../files";
import type { StaffAlert } from "../notifications";
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const money = (name: string) => numeric(name, { precision: 14, scale: 2 });
const bytea = customType<{ data: Uint8Array }>({ dataType: () => "bytea" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date());

/* ------------------------------------------------------------------ enums */

export const staffRole = pgEnum("staff_role", ["owner", "dentist", "receptionist", "accountant", "manager"]);
export const employmentStatus = pgEnum("employment_status", ["active", "on_leave", "inactive"]);
export const gender = pgEnum("gender", ["male", "female", "other"]);
export const patientStatus = pgEnum("patient_status", ["active", "inactive"]);
export const patientCategory = pgEnum("patient_category", ["regular", "vip", "staff_family", "corporate", "charity"]);
export const registrationSource = pgEnum("registration_source", [
  "walk_in",
  "referral",
  "phone",
  "whatsapp",
  "facebook",
  "instagram",
  "google",
  "website",
  "other",
]);
export const appointmentStatus = pgEnum("appointment_status", [
  "scheduled",
  "confirmed",
  "arrived",
  "in_treatment",
  "completed",
  "cancelled",
  "no_show",
]);
export const visitStatus = pgEnum("visit_status", ["in_progress", "completed"]);
export const treatmentCategory = pgEnum("treatment_category", [
  "general",
  "preventive",
  "restorative",
  "endodontics",
  "cosmetic",
  "orthodontics",
  "prosthodontics",
  "surgery",
  "pediatric",
  "periodontics",
  "diagnostic",
  "other",
]);
export const toothCondition = pgEnum("tooth_condition", [
  "healthy",
  "decayed",
  "filled",
  "missing",
  "extracted",
  "crown",
  "root_canal",
  "implant",
  "bridge",
  "veneer",
  "fractured",
  "impacted",
  "mobile",
  "other",
]);
export const treatmentRecordStatus = pgEnum("treatment_record_status", ["completed", "in_progress"]);
export const planStatus = pgEnum("plan_status", ["proposed", "accepted", "in_progress", "completed", "cancelled"]);
export const planItemStatus = pgEnum("plan_item_status", ["planned", "in_progress", "completed", "cancelled"]);
export const invoiceStatus = pgEnum("invoice_status", ["unpaid", "partially_paid", "paid", "void"]);
export const discountKind = pgEnum("discount_kind", ["percent", "fixed"]);
export const discountScope = pgEnum("discount_scope", ["item", "invoice"]);
export const paymentMethod = pgEnum("payment_method", ["cash", "bank_transfer", "card", "jazzcash", "easypaisa", "other"]);
export const paymentStatus = pgEnum("payment_status", ["completed", "void"]);
export const followUpStatus = pgEnum("follow_up_status", ["pending", "completed", "cancelled"]);
export const priority = pgEnum("priority", ["low", "normal", "high", "urgent"]);
export const movementType = pgEnum("inventory_movement_type", [
  "purchase",
  "usage",
  "adjustment_in",
  "adjustment_out",
  "return",
  "expired",
  "damaged",
]);
export const expenseCategory = pgEnum("expense_category", [
  "rent",
  "electricity",
  "salaries",
  "equipment",
  "dental_supplies",
  "laboratory",
  "maintenance",
  "marketing",
  "internet",
  "utilities",
  "other",
]);
export const documentCategory = pgEnum("document_category", [
  "xray",
  "report",
  "photo_before",
  "photo_after",
  "prescription",
  "consent",
  "other",
]);
export const commChannel = pgEnum("comm_channel", ["whatsapp", "sms", "phone", "email", "in_person"]);
export const commDirection = pgEnum("comm_direction", ["outbound", "inbound"]);
export const commStatus = pgEnum("comm_status", ["logged", "queued", "sent", "delivered", "failed"]);
export const reminderStatus = pgEnum("reminder_status", ["pending", "sent", "failed", "skipped", "cancelled"]);
export const consentType = pgEnum("consent_type", ["treatment", "marketing_photos", "data_processing"]);
export const notificationType = pgEnum("notification_type", [
  "low_stock",
  "expiry",
  "follow_up",
  "appointment",
  "payment",
  "system",
]);

/* --------------------------------------------------------------- settings */

export const clinicSettings = pgTable(
  "clinic_settings",
  {
    id: integer("id").primaryKey().default(1),
    name: text("name").notNull(),
    tagline: text("tagline"),
    address: text("address").notNull(),
    city: text("city"),
    country: text("country"),
    phone: text("phone").notNull(),
    email: text("email"),
    website: text("website"),
    /** The clinic's own legal pages, linked in the footer once their addresses are entered. */
    privacyPolicyUrl: text("privacy_policy_url"),
    termsUrl: text("terms_url"),
    /** When the clinic's own logo (clinic_logo) was last changed; null while the built-in tooth mark is used. */
    logoUpdatedAt: timestamp("logo_updated_at", { withTimezone: true }),
    facilities: text("facilities").array().notNull().default(sql`'{}'::text[]`),
    timezone: text("timezone").notNull().default("Asia/Karachi"),
    currency: text("currency").notNull().default("PKR"),
    openingTime: time("opening_time").notNull(),
    closingTime: time("closing_time").notNull(),
    // 0 = Sunday … 6 = Saturday
    workingDays: integer("working_days").array().notNull().default(sql`'{0,1,2,3,4,5,6}'::integer[]`),
    slotMinutes: integer("slot_minutes").notNull().default(15),
    defaultAppointmentMinutes: integer("default_appointment_minutes").notNull().default(30),
    patientIdPrefix: text("patient_id_prefix").notNull().default("ADC-"),
    patientIdPadding: integer("patient_id_padding").notNull().default(6),
    invoicePrefix: text("invoice_prefix").notNull().default("INV-"),
    invoicePadding: integer("invoice_padding").notNull().default(6),
    receiptPrefix: text("receipt_prefix").notNull().default("RCP-"),
    receiptPadding: integer("receipt_padding").notNull().default(6),
    prescriptionPrefix: text("prescription_prefix").notNull().default("RX-"),
    prescriptionPadding: integer("prescription_padding").notNull().default(6),
    enabledPaymentMethods: paymentMethod("enabled_payment_methods")
      .array()
      .notNull()
      .default(sql`'{cash,bank_transfer,card,jazzcash,easypaisa,other}'::payment_method[]`),
    toothNumbering: text("tooth_numbering").notNull().default("FDI"),
    invoiceFooter: text("invoice_footer"),
    invoiceTerms: text("invoice_terms"),
    prescriptionFooter: text("prescription_footer"),
    whatsappReminderTemplate: text("whatsapp_reminder_template").notNull(),
    whatsappFollowUpTemplate: text("whatsapp_follow_up_template").notNull(),
    whatsappPaymentTemplate: text("whatsapp_payment_template").notNull(),
    whatsappLabTemplate: text("whatsapp_lab_template")
      .notNull()
      .default("Assalam-o-Alaikum {patient}, this is {clinic}. We have received your {work} from the laboratory. Please reply here or call {phone} to book your visit."),
    whatsappRecallTemplate: text("whatsapp_recall_template")
      .notNull()
      .default("Assalam-o-Alaikum {patient}, this is {clinic}. We last saw you on {last_visit}. Would you like to book your next visit? Please reply here or call {phone}."),
    remindersEnabled: boolean("reminders_enabled").notNull().default(false),
    reminderChannel: commChannel("reminder_channel").notNull().default("whatsapp"),
    reminderOffsetsMinutes: integer("reminder_offsets_minutes").array().notNull().default(sql`'{1440,120}'::integer[]`),
    /** Which notifications staff receive (src/lib/notifications.ts). */
    staffAlerts: notificationType("staff_alerts")
      .array()
      .$type<StaffAlert[]>()
      .notNull()
      .default(sql`'{follow_up,appointment,payment,low_stock,expiry}'::notification_type[]`),
    sessionIdleMinutes: integer("session_idle_minutes").notNull().default(60),
    sessionMaxHours: integer("session_max_hours").notNull().default(12),
    inactivePatientMonths: integer("inactive_patient_months").notNull().default(12),
    rolePermissions: jsonb("role_permissions").$type<Record<string, string[]>>().notNull().default({}),
    /** When the scheduler last called /api/cron/reminders; null until it does for the first time. */
    schedulerRanAt: timestamp("scheduler_ran_at", { withTimezone: true }),
    updatedAt: updatedAt(),
    updatedById: uuid("updated_by_id"),
  },
  (t) => [check("clinic_settings_singleton", sql`${t.id} = 1`)],
);

/** The clinic's logo as a small PNG. It is kept in the database, so the sign-in page and invoices never depend on file storage. */
export const clinicLogo = pgTable(
  "clinic_logo",
  {
    id: integer("id").primaryKey().default(1),
    image: bytea("image").notNull(),
  },
  (t) => [check("clinic_logo_singleton", sql`${t.id} = 1`)],
);

/* ------------------------------------------------------------ staff/auth */

export const staff = pgTable(
  "staff",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fullName: text("full_name").notNull(),
    designation: text("designation"),
    role: staffRole("role").notNull(),
    phone: text("phone"),
    email: text("email"),
    joiningDate: date("joining_date"),
    employmentStatus: employmentStatus("employment_status").notNull().default("active"),
    loginEnabled: boolean("login_enabled").notNull().default(false),
    passwordHash: text("password_hash"),
    passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    failedLoginCount: integer("failed_login_count").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("staff_email_unique").on(sql`lower(${t.email})`).where(sql`${t.email} is not null`),
    index("staff_name_trgm").using("gin", t.fullName.op("gin_trgm_ops")),
    check("staff_login_requires_credentials", sql`not ${t.loginEnabled} or (${t.email} is not null and ${t.passwordHash} is not null)`),
  ],
);

export const doctors = pgTable("doctors", {
  staffId: uuid("staff_id")
    .primaryKey()
    .references(() => staff.id, { onDelete: "cascade" }),
  qualification: text("qualification"),
  specialization: text("specialization"),
  registrationNumber: text("registration_number"),
  calendarColor: text("calendar_color").notNull().default("#3979B9"),
  bio: text("bio"),
  acceptingAppointments: boolean("accepting_appointments").notNull().default(true),
});

export const sessions = pgTable(
  "sessions",
  {
    // SHA-256 of the session token; the raw token only ever lives in the HTTP-only cookie.
    id: text("id").primaryKey(),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_staff_idx").on(t.staffId)],
);

/* --------------------------------------------------------------- patients */

export const patients = pgTable(
  "patients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientCode: text("patient_code").notNull().default(""),
    fullName: text("full_name").notNull(),
    gender: gender("gender"),
    dateOfBirth: date("date_of_birth"),
    dobEstimated: boolean("dob_estimated").notNull().default(false),
    phone: text("phone").notNull(),
    whatsapp: text("whatsapp"),
    email: text("email"),
    cnic: text("cnic"),
    address: text("address"),
    city: text("city"),
    guardianName: text("guardian_name"),
    emergencyContactName: text("emergency_contact_name"),
    emergencyContactPhone: text("emergency_contact_phone"),
    emergencyContactRelation: text("emergency_contact_relation"),
    registrationDate: date("registration_date").notNull(),
    category: patientCategory("category").notNull().default("regular"),
    referredByPatientId: uuid("referred_by_patient_id"),
    referredByName: text("referred_by_name"),
    registrationSource: registrationSource("registration_source").notNull().default("walk_in"),
    assignedDentistId: uuid("assigned_dentist_id").references(() => staff.id),
    status: patientStatus("status").notNull().default("active"),
    inactiveReason: text("inactive_reason"),
    internalNotes: text("internal_notes"),
    photoKey: text("photo_key"),
    // Last 10 digits of the phone numbers: matches 0334-…, +92 334 … and 92334… alike.
    phoneKey: text("phone_key")
      .notNull()
      .generatedAlwaysAs(sql`right(regexp_replace(phone, '\\D', '', 'g'), 10)`),
    whatsappKey: text("whatsapp_key").generatedAlwaysAs(sql`right(regexp_replace(whatsapp, '\\D', '', 'g'), 10)`),
    searchText: text("search_text")
      .notNull()
      .generatedAlwaysAs(
        sql`lower(patient_code || ' ' || full_name || ' ' || regexp_replace(phone, '\\D', '', 'g') || ' ' || coalesce(regexp_replace(whatsapp, '\\D', '', 'g'), '') || ' ' || coalesce(email, '') || ' ' || coalesce(address, '') || ' ' || coalesce(city, '') || ' ' || coalesce(regexp_replace(cnic, '\\D', '', 'g'), '') || ' ' || coalesce(guardian_name, ''))`,
      ),
    mergedIntoId: uuid("merged_into_id"),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedById: uuid("deleted_by_id").references(() => staff.id),
    deleteReason: text("delete_reason"),
  },
  (t) => [
    uniqueIndex("patients_code_unique").on(t.patientCode),
    index("patients_search_trgm").using("gin", t.searchText.op("gin_trgm_ops")),
    index("patients_name_trgm").using("gin", t.fullName.op("gin_trgm_ops")),
    // The sound of the name; name_key() is written in the migration that made this index.
    index("patients_name_key_trgm").using("gin", sql`name_key(${t.fullName}) gin_trgm_ops`),
    index("patients_phone_key_idx").on(t.phoneKey),
    index("patients_whatsapp_key_idx").on(t.whatsappKey),
    index("patients_registration_idx").on(t.registrationDate),
    index("patients_dentist_idx").on(t.assignedDentistId),
    index("patients_referrer_idx").on(t.referredByPatientId),
  ],
);

export const patientMedicalHistory = pgTable("patient_medical_history", {
  patientId: uuid("patient_id")
    .primaryKey()
    .references(() => patients.id, { onDelete: "cascade" }),
  conditions: text("conditions").array().notNull().default(sql`'{}'::text[]`),
  allergies: text("allergies"),
  currentMedications: text("current_medications"),
  previousDentalProcedures: text("previous_dental_procedures"),
  bloodGroup: text("blood_group"),
  medicalAlerts: text("medical_alerts"),
  specialPrecautions: text("special_precautions"),
  notes: text("notes"),
  updatedAt: updatedAt(),
  updatedById: uuid("updated_by_id").references(() => staff.id),
});

export const patientNotes = pgTable(
  "patient_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    body: text("body").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("patient_notes_patient_idx").on(t.patientId, t.createdAt)],
);

export const patientConsents = pgTable(
  "patient_consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    type: consentType("type").notNull(),
    grantedOn: date("granted_on").notNull(),
    /** The signed consent form: a consent is only recorded with its document. */
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id),
    notes: text("notes"),
    recordedById: uuid("recorded_by_id").references(() => staff.id),
    createdAt: createdAt(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedById: uuid("revoked_by_id").references(() => staff.id),
    revokeReason: text("revoke_reason"),
  },
  (t) => [index("patient_consents_patient_idx").on(t.patientId)],
);

/* ------------------------------------------------------------- catalogue */

export const treatments = pgTable(
  "treatments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    category: treatmentCategory("category").notNull(),
    description: text("description"),
    // Null means the clinic has not set a price yet; billing then requires a price to be entered.
    standardPrice: money("standard_price"),
    durationMinutes: integer("duration_minutes"),
    defaultDentistId: uuid("default_dentist_id").references(() => staff.id),
    // Condition recorded on the dental chart when this treatment is completed on a tooth.
    chartCondition: toothCondition("chart_condition"),
    requiresTooth: boolean("requires_tooth").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("treatments_name_unique").on(sql`lower(${t.name})`),
    index("treatments_name_trgm").using("gin", t.name.op("gin_trgm_ops")),
    check("treatments_price_non_negative", sql`${t.standardPrice} is null or ${t.standardPrice} >= 0`),
  ],
);

/* ---------------------------------------------------------- appointments */

export const appointments = pgTable(
  "appointments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    dentistId: uuid("dentist_id")
      .notNull()
      .references(() => staff.id),
    treatmentId: uuid("treatment_id").references(() => treatments.id),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: appointmentStatus("status").notNull().default("scheduled"),
    notes: text("notes"),
    source: text("source").notNull().default("phone"),
    followUpId: uuid("follow_up_id"),
    visitId: uuid("visit_id"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    arrivedAt: timestamp("arrived_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("appointments_starts_idx").on(t.startsAt),
    index("appointments_dentist_idx").on(t.dentistId, t.startsAt),
    index("appointments_patient_idx").on(t.patientId, t.startsAt),
    check("appointments_time_order", sql`${t.endsAt} > ${t.startsAt}`),
  ],
);

/** Days on which the clinic is closed, or one dentist is away. The weekly closed days are in the settings. */
export const daysOff = pgTable(
  "days_off",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Who is away; null when the whole clinic is closed. */
    dentistId: uuid("dentist_id").references(() => staff.id),
    fromDate: date("from_date").notNull(),
    toDate: date("to_date").notNull(),
    reason: text("reason").notNull(),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
  },
  (t) => [index("days_off_to_idx").on(t.toDate), check("days_off_order", sql`${t.toDate} >= ${t.fromDate}`)],
);

export const appointmentReminders = pgTable(
  "appointment_reminders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    appointmentId: uuid("appointment_id")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    channel: commChannel("channel").notNull(),
    offsetMinutes: integer("offset_minutes").notNull(),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    status: reminderStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    communicationId: uuid("communication_id"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("appointment_reminders_unique").on(t.appointmentId, t.channel, t.offsetMinutes),
    index("appointment_reminders_due_idx").on(t.status, t.scheduledFor),
  ],
);

/* ------------------------------------------------------------------ visits */

export const visits = pgTable(
  "visits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    appointmentId: uuid("appointment_id").references(() => appointments.id),
    dentistId: uuid("dentist_id").references(() => staff.id),
    visitDate: date("visit_date").notNull(),
    checkInAt: timestamp("check_in_at", { withTimezone: true }),
    checkOutAt: timestamp("check_out_at", { withTimezone: true }),
    reason: text("reason"),
    clinicalFindings: text("clinical_findings"),
    diagnosis: text("diagnosis"),
    notes: text("notes"),
    nextVisitDate: date("next_visit_date"),
    nextVisitNotes: text("next_visit_notes"),
    status: visitStatus("status").notNull().default("in_progress"),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("visits_patient_idx").on(t.patientId, t.visitDate),
    index("visits_date_idx").on(t.visitDate),
    uniqueIndex("visits_appointment_unique").on(t.appointmentId).where(sql`${t.appointmentId} is not null`),
  ],
);

/* -------------------------------------------------------- treatment plans */

export const treatmentPlans = pgTable(
  "treatment_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    dentistId: uuid("dentist_id").references(() => staff.id),
    title: text("title").notNull(),
    status: planStatus("status").notNull().default("proposed"),
    notes: text("notes"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("treatment_plans_patient_idx").on(t.patientId)],
);

export const treatmentPlanItems = pgTable(
  "treatment_plan_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => treatmentPlans.id, { onDelete: "cascade" }),
    treatmentId: uuid("treatment_id").references(() => treatments.id),
    description: text("description").notNull(),
    toothNumbers: text("tooth_numbers").array().notNull().default(sql`'{}'::text[]`),
    estimatedCost: money("estimated_cost").notNull().default("0"),
    status: planItemStatus("status").notNull().default("planned"),
    phase: integer("phase").notNull().default(1),
    sortOrder: integer("sort_order").notNull().default(0),
    treatmentRecordId: uuid("treatment_record_id"),
    createdAt: createdAt(),
  },
  (t) => [
    index("treatment_plan_items_plan_idx").on(t.planId),
    check("plan_item_cost_non_negative", sql`${t.estimatedCost} >= 0`),
  ],
);

/* ------------------------------------------------------ treatment records */

export const treatmentRecords = pgTable(
  "treatment_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    visitId: uuid("visit_id").references(() => visits.id),
    dentistId: uuid("dentist_id")
      .notNull()
      .references(() => staff.id),
    treatmentId: uuid("treatment_id").references(() => treatments.id),
    planItemId: uuid("plan_item_id").references(() => treatmentPlanItems.id),
    performedOn: date("performed_on").notNull(),
    treatmentName: text("treatment_name").notNull(),
    toothNumbers: text("tooth_numbers").array().notNull().default(sql`'{}'::text[]`),
    clinicalObservations: text("clinical_observations"),
    procedureNotes: text("procedure_notes"),
    materialsUsed: text("materials_used"),
    cost: money("cost").notNull().default("0"),
    status: treatmentRecordStatus("status").notNull().default("completed"),
    followUpDate: date("follow_up_date"),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("treatment_records_patient_idx").on(t.patientId, t.performedOn),
    index("treatment_records_date_idx").on(t.performedOn),
    index("treatment_records_treatment_idx").on(t.treatmentId),
    index("treatment_records_dentist_idx").on(t.dentistId),
    index("treatment_records_name_trgm").using("gin", t.treatmentName.op("gin_trgm_ops")),
    check("treatment_record_cost_non_negative", sql`${t.cost} >= 0`),
  ],
);

/* ------------------------------------------------------------ dental chart */

export const dentalCharts = pgTable(
  "dental_charts",
  {
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    // Stored in FDI two-digit notation; other notations are display conversions.
    tooth: text("tooth").notNull(),
    condition: toothCondition("condition").notNull(),
    surfaces: text("surfaces").array().notNull().default(sql`'{}'::text[]`),
    notes: text("notes"),
    updatedAt: updatedAt(),
    updatedById: uuid("updated_by_id").references(() => staff.id),
  },
  (t) => [primaryKey({ columns: [t.patientId, t.tooth] })],
);

export const dentalChartHistory = pgTable(
  "dental_chart_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    tooth: text("tooth").notNull(),
    condition: toothCondition("condition").notNull(),
    previousCondition: toothCondition("previous_condition"),
    surfaces: text("surfaces").array().notNull().default(sql`'{}'::text[]`),
    notes: text("notes"),
    treatmentRecordId: uuid("treatment_record_id").references(() => treatmentRecords.id),
    recordedById: uuid("recorded_by_id").references(() => staff.id),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("dental_chart_history_patient_idx").on(t.patientId, t.tooth, t.recordedAt)],
);

/* ---------------------------------------------------------------- billing */

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceNumber: text("invoice_number").notNull().default(""),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    visitId: uuid("visit_id").references(() => visits.id),
    dentistId: uuid("dentist_id").references(() => staff.id),
    issueDate: date("issue_date").notNull(),
    dueDate: date("due_date"),
    subtotal: money("subtotal").notNull().default("0"),
    itemDiscountTotal: money("item_discount_total").notNull().default("0"),
    invoiceDiscountKind: discountKind("invoice_discount_kind"),
    invoiceDiscountValue: money("invoice_discount_value"),
    invoiceDiscountAmount: money("invoice_discount_amount").notNull().default("0"),
    total: money("total").notNull().default("0"),
    amountPaid: money("amount_paid").notNull().default("0"),
    balance: money("balance").notNull().default("0"),
    status: invoiceStatus("status").notNull().default("unpaid"),
    notes: text("notes"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedById: uuid("voided_by_id").references(() => staff.id),
    voidReason: text("void_reason"),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("invoices_number_unique").on(t.invoiceNumber),
    index("invoices_patient_idx").on(t.patientId),
    index("invoices_issue_date_idx").on(t.issueDate),
    index("invoices_status_idx").on(t.status),
    index("invoices_number_trgm").using("gin", t.invoiceNumber.op("gin_trgm_ops")),
    check("invoices_amounts_valid", sql`${t.total} >= 0 and ${t.amountPaid} >= 0 and ${t.amountPaid} <= ${t.total}`),
    check("invoices_balance_consistent", sql`${t.balance} = ${t.total} - ${t.amountPaid}`),
    check("invoices_void_has_no_payments", sql`${t.status} <> 'void' or ${t.amountPaid} = 0`),
  ],
);

export const invoiceItems = pgTable(
  "invoice_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    treatmentId: uuid("treatment_id").references(() => treatments.id),
    treatmentRecordId: uuid("treatment_record_id").references(() => treatmentRecords.id),
    description: text("description").notNull(),
    toothNumbers: text("tooth_numbers").array().notNull().default(sql`'{}'::text[]`),
    quantity: integer("quantity").notNull().default(1),
    unitPrice: money("unit_price").notNull(),
    discountKind: discountKind("discount_kind"),
    discountValue: money("discount_value"),
    discountAmount: money("discount_amount").notNull().default("0"),
    lineTotal: money("line_total").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("invoice_items_invoice_idx").on(t.invoiceId),
    index("invoice_items_record_idx").on(t.treatmentRecordId),
    index("invoice_items_description_trgm").using("gin", t.description.op("gin_trgm_ops")),
    check("invoice_items_valid", sql`${t.quantity} > 0 and ${t.unitPrice} >= 0 and ${t.discountAmount} >= 0 and ${t.lineTotal} >= 0`),
  ],
);

export const discounts = pgTable(
  "discounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id),
    invoiceItemId: uuid("invoice_item_id").references(() => invoiceItems.id, { onDelete: "set null" }),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    scope: discountScope("scope").notNull(),
    kind: discountKind("kind").notNull(),
    value: money("value").notNull(),
    amount: money("amount").notNull(),
    description: text("description"),
    reason: text("reason").notNull(),
    authorizedById: uuid("authorized_by_id")
      .notNull()
      .references(() => staff.id),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
    // Set when the invoice is edited or voided; superseded rows are kept for the audit trail.
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
  },
  (t) => [
    index("discounts_invoice_idx").on(t.invoiceId),
    index("discounts_patient_idx").on(t.patientId),
    check("discounts_amount_positive", sql`${t.amount} > 0`),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    receiptNumber: text("receipt_number").notNull().default(""),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    amount: money("amount").notNull(),
    method: paymentMethod("method").notNull(),
    reference: text("reference"),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
    receivedById: uuid("received_by_id").references(() => staff.id),
    notes: text("notes"),
    status: paymentStatus("status").notNull().default("completed"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedById: uuid("voided_by_id").references(() => staff.id),
    voidReason: text("void_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("payments_receipt_unique").on(t.receiptNumber),
    index("payments_invoice_idx").on(t.invoiceId),
    index("payments_patient_idx").on(t.patientId),
    index("payments_paid_at_idx").on(t.paidAt),
    index("payments_receipt_trgm").using("gin", t.receiptNumber.op("gin_trgm_ops")),
    index("payments_reference_trgm").using("gin", t.reference.op("gin_trgm_ops")),
    check("payments_amount_positive", sql`${t.amount} > 0`),
  ],
);

/** The cash count at the end of a day. Expected cash is the opening cash plus cash payments minus cash expenses. */
export const dailyClosings = pgTable(
  "daily_closings",
  {
    closingDate: date("closing_date").primaryKey(),
    openingCash: money("opening_cash").notNull().default("0"),
    expectedCash: money("expected_cash").notNull(),
    countedCash: money("counted_cash").notNull(),
    difference: money("difference").notNull(),
    notes: text("notes"),
    closedById: uuid("closed_by_id").references(() => staff.id),
    closedAt: timestamp("closed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check("daily_closings_amounts_valid", sql`${t.openingCash} >= 0 and ${t.countedCash} >= 0`),
    check("daily_closings_difference_consistent", sql`${t.difference} = ${t.countedCash} - ${t.expectedCash}`),
  ],
);

/* ------------------------------------------------------------ follow-ups */

export const followUps = pgTable(
  "follow_ups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    treatmentRecordId: uuid("treatment_record_id").references(() => treatmentRecords.id),
    treatmentId: uuid("treatment_id").references(() => treatments.id),
    dentistId: uuid("dentist_id").references(() => staff.id),
    dueDate: date("due_date").notNull(),
    reason: text("reason").notNull(),
    priority: priority("priority").notNull().default("normal"),
    status: followUpStatus("status").notNull().default("pending"),
    notes: text("notes"),
    outcome: text("outcome"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedById: uuid("completed_by_id").references(() => staff.id),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    lastContactedAt: timestamp("last_contacted_at", { withTimezone: true }),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("follow_ups_due_idx").on(t.status, t.dueDate),
    index("follow_ups_patient_idx").on(t.patientId),
  ],
);

/* ---------------------------------------------------------- prescriptions */

export const prescriptions = pgTable(
  "prescriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    rxNumber: text("rx_number").notNull().default(""),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    visitId: uuid("visit_id").references(() => visits.id),
    dentistId: uuid("dentist_id")
      .notNull()
      .references(() => staff.id),
    issuedOn: date("issued_on").notNull(),
    diagnosis: text("diagnosis"),
    advice: text("advice"),
    notes: text("notes"),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    // Cancelled prescriptions stay on file with who cancelled them and why.
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedById: uuid("deleted_by_id").references(() => staff.id),
    deleteReason: text("delete_reason"),
  },
  (t) => [
    uniqueIndex("prescriptions_number_unique").on(t.rxNumber),
    index("prescriptions_patient_idx").on(t.patientId),
    index("prescriptions_issued_idx").on(t.issuedOn),
  ],
);

export const prescriptionItems = pgTable(
  "prescription_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    prescriptionId: uuid("prescription_id")
      .notNull()
      .references(() => prescriptions.id, { onDelete: "cascade" }),
    medicine: text("medicine").notNull(),
    dosage: text("dosage"),
    frequency: text("frequency"),
    duration: text("duration"),
    instructions: text("instructions"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("prescription_items_rx_idx").on(t.prescriptionId),
    index("prescription_items_medicine_trgm").using("gin", t.medicine.op("gin_trgm_ops")),
  ],
);

export type PrescriptionTemplateItem = {
  medicine: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
};

export const prescriptionTemplates = pgTable("prescription_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  diagnosis: text("diagnosis"),
  advice: text("advice"),
  items: jsonb("items").$type<PrescriptionTemplateItem[]>().notNull().default([]),
  createdById: uuid("created_by_id").references(() => staff.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* --------------------------------------------------------------- inventory */

export const suppliers = pgTable("suppliers", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  contactPerson: text("contact_person"),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  notes: text("notes"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Work a dental laboratory makes for a patient. Its dates say where it is: at the laboratory, back at the clinic, or fitted. */
export const labOrders = pgTable(
  "lab_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    dentistId: uuid("dentist_id")
      .notNull()
      .references(() => staff.id),
    /** The laboratory, one of the clinic's suppliers. */
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    work: text("work").notNull(),
    toothNumbers: text("tooth_numbers").array().notNull().default(sql`'{}'::text[]`),
    shade: text("shade"),
    instructions: text("instructions"),
    sentOn: date("sent_on").notNull(),
    dueOn: date("due_on").notNull(),
    receivedOn: date("received_on"),
    fittedOn: date("fitted_on"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("lab_orders_patient_idx").on(t.patientId),
    index("lab_orders_dentist_idx").on(t.dentistId),
    index("lab_orders_open_idx")
      .on(t.dueOn)
      .where(sql`${t.fittedOn} is null and ${t.cancelledAt} is null`),
    // Dates still open are null, and a comparison with them does not count.
    check("lab_orders_dates", sql`${t.dueOn} >= ${t.sentOn} and ${t.receivedOn} >= ${t.sentOn} and ${t.fittedOn} >= ${t.receivedOn}`),
    check("lab_orders_fitted_after_return", sql`${t.fittedOn} is null or (${t.receivedOn} is not null and ${t.cancelledAt} is null)`),
  ],
);

export const inventory = pgTable(
  "inventory",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    sku: text("sku"),
    unit: text("unit").notNull(),
    currentStock: numeric("current_stock", { precision: 12, scale: 2 }).notNull().default("0"),
    minStock: numeric("min_stock", { precision: 12, scale: 2 }).notNull().default("0"),
    purchasePrice: money("purchase_price"),
    supplierId: uuid("supplier_id").references(() => suppliers.id),
    lastPurchaseDate: date("last_purchase_date"),
    expiryDate: date("expiry_date"),
    location: text("location"),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("inventory_sku_unique").on(sql`lower(${t.sku})`).where(sql`${t.sku} is not null`),
    index("inventory_name_trgm").using("gin", t.name.op("gin_trgm_ops")),
    check("inventory_stock_non_negative", sql`${t.currentStock} >= 0 and ${t.minStock} >= 0`),
  ],
);

export const inventoryMovements = pgTable(
  "inventory_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => inventory.id),
    type: movementType("type").notNull(),
    // Signed: positive adds stock, negative removes it.
    quantity: numeric("quantity", { precision: 12, scale: 2 }).notNull(),
    unitCost: money("unit_cost"),
    supplierId: uuid("supplier_id").references(() => suppliers.id),
    reference: text("reference"),
    notes: text("notes"),
    expiryDate: date("expiry_date"),
    balanceAfter: numeric("balance_after", { precision: 12, scale: 2 }).notNull(),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("inventory_movements_item_idx").on(t.itemId, t.createdAt),
    check("inventory_movements_nonzero", sql`${t.quantity} <> 0`),
  ],
);

/* ----------------------------------------------------------------- expenses */

export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    category: expenseCategory("category").notNull(),
    amount: money("amount").notNull(),
    expenseDate: date("expense_date").notNull(),
    description: text("description").notNull(),
    paidTo: text("paid_to"),
    paymentMethod: paymentMethod("payment_method").notNull(),
    reference: text("reference"),
    receiptKey: text("receipt_key"),
    receiptName: text("receipt_name"),
    receiptMime: text("receipt_mime"),
    recordedById: uuid("recorded_by_id").references(() => staff.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedById: uuid("deleted_by_id").references(() => staff.id),
    deleteReason: text("delete_reason"),
  },
  (t) => [
    index("expenses_date_idx").on(t.expenseDate),
    index("expenses_description_trgm").using("gin", t.description.op("gin_trgm_ops")),
    check("expenses_amount_positive", sql`${t.amount} > 0`),
  ],
);

/* ---------------------------------------------------------------- documents */

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    category: documentCategory("category").notNull(),
    title: text("title").notNull(),
    storageKey: text("storage_key").notNull(),
    /** A small WebP preview, for images only. */
    thumbnailKey: text("thumbnail_key"),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").$type<UploadType>().notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    visitId: uuid("visit_id").references(() => visits.id),
    treatmentRecordId: uuid("treatment_record_id").references(() => treatmentRecords.id),
    /** When it was taken or issued; for a consent form, the day it was signed. */
    takenOn: date("taken_on").notNull(),
    notes: text("notes"),
    approvedForMarketing: boolean("approved_for_marketing").notNull().default(false),
    uploadedById: uuid("uploaded_by_id").references(() => staff.id),
    createdAt: createdAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedById: uuid("deleted_by_id").references(() => staff.id),
    deleteReason: text("delete_reason"),
  },
  (t) => [
    uniqueIndex("documents_storage_key_unique").on(t.storageKey),
    index("documents_patient_idx").on(t.patientId, t.createdAt),
    check("documents_marketing_photos_only", sql`not ${t.approvedForMarketing} or ${t.category} in ('photo_before', 'photo_after')`),
    check("documents_photos_are_images", sql`${t.category} not in ('photo_before', 'photo_after') or ${t.mimeType} like 'image/%'`),
  ],
);

/* ----------------------------------------------------------- communication */

export const communications = pgTable(
  "communications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    patientId: uuid("patient_id")
      .notNull()
      .references(() => patients.id),
    channel: commChannel("channel").notNull(),
    direction: commDirection("direction").notNull().default("outbound"),
    purpose: text("purpose").notNull(),
    body: text("body"),
    status: commStatus("status").notNull(),
    provider: text("provider"),
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    appointmentId: uuid("appointment_id").references(() => appointments.id),
    followUpId: uuid("follow_up_id").references(() => followUps.id),
    invoiceId: uuid("invoice_id").references(() => invoices.id),
    createdById: uuid("created_by_id").references(() => staff.id),
    createdAt: createdAt(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [
    index("communications_patient_idx").on(t.patientId, t.createdAt),
    index("communications_provider_message_idx")
      .on(t.providerMessageId)
      .where(sql`${t.providerMessageId} is not null`),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    type: notificationType("type").$type<StaffAlert>().notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    link: text("link").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("notifications_dedupe_unique").on(t.staffId, t.dedupeKey),
    index("notifications_staff_idx").on(t.staffId, t.createdAt),
  ],
);

/* ------------------------------------------------------------- submissions */

/** The number of every payment, invoice, treatment, prescription, expense and stock form that was saved (see services/submissions.ts). */
export const formSubmissions = pgTable("form_submissions", {
  id: uuid("id").primaryKey(),
  createdAt: createdAt(),
});

/* ---------------------------------------------------------------- auditing */

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
    staffId: uuid("staff_id").references(() => staff.id, { onDelete: "set null" }),
    staffName: text("staff_name"),
    action: text("action").notNull(),
    entityType: text("entity_type").$type<AuditEntity>().notNull(),
    entityId: text("entity_id"),
    patientId: uuid("patient_id"),
    summary: text("summary").notNull(),
    changes: jsonb("changes"),
    ipAddress: text("ip_address"),
  },
  (t) => [
    index("audit_logs_at_idx").on(t.at),
    index("audit_logs_entity_idx").on(t.entityType, t.entityId),
    index("audit_logs_patient_idx").on(t.patientId, t.at),
    index("audit_logs_staff_idx").on(t.staffId, t.at),
  ],
);
