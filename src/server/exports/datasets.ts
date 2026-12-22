import { sql, type SQL } from "drizzle-orm";
import { entityLabel, type AuditEntity } from "@/lib/audit";
import type { Permission } from "@/lib/permissions";
import { ROLE_LABELS } from "@/lib/permissions";
import {
  appointmentSourceLabels,
  appointmentStatusMeta,
  commChannelLabels,
  commStatusMeta,
  communicationPurposeLabels,
  consentTypeLabels,
  documentCategoryLabels,
  employmentStatusMeta,
  expenseCategoryLabels,
  followUpDisplayMeta,
  genderLabels,
  invoiceStatusMeta,
  movementTypeLabels,
  patientCategoryLabels,
  paymentMethodLabels,
  planItemStatusMeta,
  planStatusMeta,
  priorityMeta,
  registrationSourceLabels,
  toothConditionMeta,
  treatmentCategoryLabels,
  treatmentRecordStatusMeta,
  visitStatusMeta,
} from "@/lib/labels";
import type { ColumnKind } from "@/lib/reports";

/**
 * The clinic's records as flat tables for the data export: one row per record, names instead of ids, and
 * the patient ID on everything that belongs to a patient, so the tables can be joined again elsewhere.
 * Archived patients and voided invoices are included and marked; records staff deleted are not.
 */

type Labels = Record<string, string> | ((value: string) => string);
/** `labels` turns a stored value ("bank_transfer") into the words staff know. */
type Column = readonly [label: string, kind: ColumnKind, labels?: Labels];

type QueryContext = {
  /** A stored moment as the clinic's clock showed it: "2026-03-15 17:30". */
  at: (column: string) => SQL;
  /** Kinds of record whose audit entries the reader may not read. */
  closed: AuditEntity[];
};

export type Dataset = {
  title: string;
  description: string;
  group: "Patients" | "Clinical" | "Money" | "Clinic";
  /** Needed besides the permission to export. */
  permission?: Permission;
  /** Keyed by the names the query gives its columns. */
  columns: Record<string, Column>;
  query: (context: QueryContext) => SQL;
};

const meta = (labels: Record<string, { label: string }>): Labels => (value) => labels[value].label;
const yesNo = (condition: string) => sql.raw(`case when ${condition} then 'Yes' else 'No' end`);

const PATIENT = { patient_code: ["Patient ID", "text"], patient: ["Patient", "text"] } as const;
const patientColumns = sql.raw("p.patient_code, p.full_name as patient");

export const DATASETS = {
  patients: {
    title: "Patients",
    description: "Contact details, guardian, emergency contact, last visit and how they found the clinic.",
    group: "Patients",
    permission: "patients.view",
    columns: {
      patient_code: ["Patient ID", "text"],
      full_name: ["Name", "text"],
      status: ["Status", "text"],
      registration_date: ["Registered on", "date"],
      last_visit: ["Last visit", "date"],
      gender: ["Gender", "text", genderLabels],
      date_of_birth: ["Date of birth", "date"],
      dob_estimated: ["Date of birth estimated", "text"],
      phone: ["Phone", "text"],
      whatsapp: ["WhatsApp", "text"],
      email: ["Email", "text"],
      cnic: ["CNIC", "text"],
      address: ["Address", "text"],
      city: ["City", "text"],
      guardian_name: ["Guardian", "text"],
      emergency_contact_name: ["Emergency contact", "text"],
      emergency_contact_phone: ["Emergency phone", "text"],
      emergency_contact_relation: ["Relation", "text"],
      category: ["Category", "text", patientCategoryLabels],
      registration_source: ["How they found us", "text", registrationSourceLabels],
      referred_by: ["Referred by", "text"],
      dentist: ["Assigned dentist", "text"],
      inactive_reason: ["Why inactive", "text"],
      internal_notes: ["Internal notes", "text"],
    },
    query: () => sql`
      select p.patient_code, p.full_name, p.registration_date, (select max(v.visit_date) from visits v where v.patient_id = p.id) as last_visit,
        p.gender, p.date_of_birth, ${yesNo("p.dob_estimated")} as dob_estimated, p.phone, p.whatsapp, p.email, p.cnic,
        p.address, p.city, p.guardian_name, p.emergency_contact_name, p.emergency_contact_phone, p.emergency_contact_relation, p.category, p.registration_source,
        coalesce(r.full_name || ' (' || r.patient_code || ')', p.referred_by_name) as referred_by, d.full_name as dentist, p.inactive_reason, p.internal_notes,
        case when m.id is not null then 'Merged into ' || m.patient_code when p.deleted_at is not null then 'Archived' when p.status = 'inactive' then 'Inactive' else 'Active' end as status
      from patients p
      left join patients r on r.id = p.referred_by_patient_id
      left join patients m on m.id = p.merged_into_id
      left join staff d on d.id = p.assigned_dentist_id
      order by p.patient_code`,
  },

  patient_notes: {
    title: "Patient notes",
    description: "Notes staff left on patient files.",
    group: "Patients",
    permission: "patients.view",
    columns: { written_at: ["Written", "datetime"], ...PATIENT, body: ["Note", "text"], pinned: ["Pinned", "text"], author: ["By", "text"] },
    query: ({ at }) => sql`
      select ${at("n.created_at")} as written_at, ${patientColumns}, n.body, ${yesNo("n.pinned")} as pinned, s.full_name as author
      from patient_notes n join patients p on p.id = n.patient_id left join staff s on s.id = n.created_by_id
      where n.deleted_at is null
      order by n.created_at, n.id`,
  },

  appointments: {
    title: "Appointments",
    description: "Every booking with its outcome.",
    group: "Patients",
    permission: "appointments.view",
    columns: {
      starts_at: ["Starts", "datetime"],
      ends_at: ["Ends", "datetime"],
      ...PATIENT,
      dentist: ["Dentist", "text"],
      treatment: ["Treatment", "text"],
      status: ["Status", "text", meta(appointmentStatusMeta)],
      source: ["Booked through", "text", appointmentSourceLabels],
      notes: ["Notes", "text"],
      cancel_reason: ["Reason for cancelling", "text"],
      booked_at: ["Booked on", "datetime"],
      booked_by: ["Booked by", "text"],
    },
    query: ({ at }) => sql`
      select ${at("a.starts_at")} as starts_at, ${at("a.ends_at")} as ends_at, ${patientColumns}, d.full_name as dentist, t.name as treatment, a.status, a.source, a.notes, a.cancel_reason,
        ${at("a.created_at")} as booked_at, s.full_name as booked_by
      from appointments a join patients p on p.id = a.patient_id join staff d on d.id = a.dentist_id
      left join treatments t on t.id = a.treatment_id left join staff s on s.id = a.created_by_id
      order by a.starts_at, a.id`,
  },

  follow_ups: {
    title: "Follow-ups",
    description: "Reminders to contact patients again, with what came of them.",
    group: "Patients",
    permission: "followups.manage",
    columns: {
      due_date: ["Due", "date"],
      ...PATIENT,
      reason: ["Reason", "text"],
      treatment: ["Treatment", "text"],
      dentist: ["Dentist", "text"],
      priority: ["Priority", "text", meta(priorityMeta)],
      status: ["Status", "text", (status) => (status === "pending" ? "Pending" : followUpDisplayMeta[status].label)],
      outcome: ["Outcome", "text"],
      completed_at: ["Completed", "datetime"],
      last_contacted_at: ["Last contacted", "datetime"],
      notes: ["Notes", "text"],
    },
    query: ({ at }) => sql`
      select f.due_date, ${patientColumns}, f.reason, t.name as treatment, d.full_name as dentist, f.priority, f.status, f.outcome, ${at("f.completed_at")} as completed_at,
        ${at("f.last_contacted_at")} as last_contacted_at, f.notes
      from follow_ups f join patients p on p.id = f.patient_id left join treatments t on t.id = f.treatment_id left join staff d on d.id = f.dentist_id
      order by f.due_date, f.id`,
  },

  communications: {
    title: "Messages and calls",
    description: "Contact with patients that was sent or logged.",
    group: "Patients",
    permission: "patients.view",
    columns: {
      created: ["When", "datetime"],
      ...PATIENT,
      channel: ["Channel", "text", commChannelLabels],
      direction: ["Direction", "text", { inbound: "From the patient", outbound: "To the patient" }],
      purpose: ["About", "text", communicationPurposeLabels],
      body: ["Text", "text"],
      status: ["Status", "text", meta(commStatusMeta)],
      author: ["By", "text"],
    },
    query: ({ at }) => sql`
      select ${at("c.created_at")} as created, ${patientColumns}, c.channel, c.direction, c.purpose, c.body, c.status, s.full_name as author
      from communications c join patients p on p.id = c.patient_id left join staff s on s.id = c.created_by_id
      order by c.created_at, c.id`,
  },

  documents: {
    title: "Documents list",
    description: "What was uploaded to patient files. The files themselves are in the file storage.",
    group: "Patients",
    permission: "documents.view",
    columns: {
      uploaded_at: ["Uploaded", "datetime"],
      ...PATIENT,
      category: ["Kind", "text", documentCategoryLabels],
      title: ["Title", "text"],
      file_name: ["File name", "text"],
      taken_on: ["Taken on", "date"],
      approved: ["Approved for marketing", "text"],
      notes: ["Notes", "text"],
      author: ["Uploaded by", "text"],
    },
    query: ({ at }) => sql`
      select ${at("d.created_at")} as uploaded_at, ${patientColumns}, d.category, d.title, d.file_name, d.taken_on, ${yesNo("d.approved_for_marketing")} as approved, d.notes, s.full_name as author
      from documents d join patients p on p.id = d.patient_id left join staff s on s.id = d.uploaded_by_id
      where d.deleted_at is null
      order by d.created_at, d.id`,
  },

  consents: {
    title: "Consents",
    description: "What patients agreed to, and what they withdrew.",
    group: "Patients",
    permission: "documents.view",
    columns: {
      granted_on: ["Given on", "date"],
      ...PATIENT,
      type: ["Consent", "text", consentTypeLabels],
      notes: ["Notes", "text"],
      author: ["Recorded by", "text"],
      revoked_at: ["Withdrawn", "datetime"],
      revoke_reason: ["Reason for withdrawing", "text"],
    },
    query: ({ at }) => sql`
      select c.granted_on, ${patientColumns}, c.type, c.notes, s.full_name as author, ${at("c.revoked_at")} as revoked_at, c.revoke_reason
      from patient_consents c join patients p on p.id = c.patient_id left join staff s on s.id = c.recorded_by_id
      order by c.granted_on, c.id`,
  },

  medical_histories: {
    title: "Medical histories",
    description: "Conditions, allergies, medicines and alerts.",
    group: "Clinical",
    permission: "medical.view",
    columns: {
      ...PATIENT,
      medical_alerts: ["Medical alerts", "text"],
      allergies: ["Allergies", "text"],
      conditions: ["Conditions", "text"],
      current_medications: ["Current medicines", "text"],
      previous_dental_procedures: ["Previous dental work", "text"],
      blood_group: ["Blood group", "text"],
      special_precautions: ["Special precautions", "text"],
      notes: ["Notes", "text"],
      updated: ["Updated", "datetime"],
    },
    query: ({ at }) => sql`
      select ${patientColumns}, h.medical_alerts, h.allergies, nullif(array_to_string(h.conditions, ', '), '') as conditions, h.current_medications, h.previous_dental_procedures, h.blood_group,
        h.special_precautions, h.notes, ${at("h.updated_at")} as updated
      from patient_medical_history h join patients p on p.id = h.patient_id
      order by p.patient_code`,
  },

  visits: {
    title: "Visits",
    description: "Reason, findings and diagnosis of every visit.",
    group: "Clinical",
    permission: "medical.view",
    columns: {
      visit_date: ["Date", "date"],
      ...PATIENT,
      dentist: ["Dentist", "text"],
      status: ["Status", "text", meta(visitStatusMeta)],
      check_in: ["Checked in", "datetime"],
      check_out: ["Checked out", "datetime"],
      reason: ["Reason", "text"],
      clinical_findings: ["Findings", "text"],
      diagnosis: ["Diagnosis", "text"],
      notes: ["Notes", "text"],
      next_visit_date: ["Next visit", "date"],
      next_visit_notes: ["Next visit notes", "text"],
    },
    query: ({ at }) => sql`
      select v.visit_date, ${patientColumns}, d.full_name as dentist, v.status, ${at("v.check_in_at")} as check_in, ${at("v.check_out_at")} as check_out, v.reason, v.clinical_findings, v.diagnosis,
        v.notes, v.next_visit_date, v.next_visit_notes
      from visits v join patients p on p.id = v.patient_id left join staff d on d.id = v.dentist_id
      order by v.visit_date, v.created_at, v.id`,
  },

  treatment_records: {
    title: "Treatments performed",
    description: "Every treatment recorded, with teeth, notes and charge.",
    group: "Clinical",
    permission: "medical.view",
    columns: {
      performed_on: ["Date", "date"],
      ...PATIENT,
      dentist: ["Dentist", "text"],
      treatment_name: ["Treatment", "text"],
      teeth: ["Teeth (FDI)", "text"],
      status: ["Status", "text", meta(treatmentRecordStatusMeta)],
      cost: ["Charge", "money"],
      clinical_observations: ["Observations", "text"],
      procedure_notes: ["Procedure notes", "text"],
      materials_used: ["Materials", "text"],
      follow_up_date: ["Follow-up", "date"],
    },
    query: () => sql`
      select r.performed_on, ${patientColumns}, d.full_name as dentist, r.treatment_name, nullif(array_to_string(r.tooth_numbers, ', '), '') as teeth, r.status, r.cost, r.clinical_observations,
        r.procedure_notes, r.materials_used, r.follow_up_date
      from treatment_records r join patients p on p.id = r.patient_id left join staff d on d.id = r.dentist_id
      order by r.performed_on, r.created_at, r.id`,
  },

  treatment_plans: {
    title: "Treatment plans",
    description: "One row per planned treatment, with its estimate.",
    group: "Clinical",
    permission: "medical.view",
    columns: {
      created: ["Created", "datetime"],
      ...PATIENT,
      dentist: ["Dentist", "text"],
      plan: ["Plan", "text"],
      plan_status: ["Plan status", "text", meta(planStatusMeta)],
      phase: ["Phase", "count"],
      description: ["Treatment", "text"],
      teeth: ["Teeth (FDI)", "text"],
      estimated_cost: ["Estimate", "money"],
      item_status: ["Status", "text", meta(planItemStatusMeta)],
    },
    query: ({ at }) => sql`
      select ${at("tp.created_at")} as created, ${patientColumns}, d.full_name as dentist, tp.title as plan, tp.status as plan_status, i.phase, i.description,
        nullif(array_to_string(i.tooth_numbers, ', '), '') as teeth, i.estimated_cost, i.status as item_status
      from treatment_plan_items i join treatment_plans tp on tp.id = i.plan_id join patients p on p.id = tp.patient_id left join staff d on d.id = tp.dentist_id
      order by tp.created_at, tp.id, i.sort_order, i.id`,
  },

  dental_charts: {
    title: "Dental charts",
    description: "The present condition of every charted tooth.",
    group: "Clinical",
    permission: "medical.view",
    columns: {
      ...PATIENT,
      tooth: ["Tooth (FDI)", "text"],
      condition: ["Condition", "text", meta(toothConditionMeta)],
      surfaces: ["Surfaces", "text"],
      notes: ["Notes", "text"],
      updated: ["Updated", "datetime"],
    },
    query: ({ at }) => sql`
      select ${patientColumns}, c.tooth, c.condition, nullif(array_to_string(c.surfaces, ', '), '') as surfaces, c.notes, ${at("c.updated_at")} as updated
      from dental_charts c join patients p on p.id = c.patient_id
      order by p.patient_code, c.tooth`,
  },

  lab_orders: {
    title: "Lab work",
    description: "What dental laboratories made, for whom, and when it came back.",
    group: "Clinical",
    permission: "lab.manage",
    columns: {
      sent_on: ["Sent", "date"],
      ...PATIENT,
      work: ["Work", "text"],
      teeth: ["Teeth (FDI)", "text"],
      shade: ["Shade", "text"],
      instructions: ["Instructions", "text"],
      laboratory: ["Laboratory", "text"],
      dentist: ["Dentist", "text"],
      due_on: ["Due back", "date"],
      received_on: ["Came back", "date"],
      fitted_on: ["Fitted", "date"],
      cancelled_at: ["Cancelled", "datetime"],
      cancel_reason: ["Reason", "text"],
    },
    query: ({ at }) => sql`
      select l.sent_on, ${patientColumns}, l.work, nullif(array_to_string(l.tooth_numbers, ', '), '') as teeth, l.shade, l.instructions, s.name as laboratory, d.full_name as dentist,
        l.due_on, l.received_on, l.fitted_on, ${at("l.cancelled_at")} as cancelled_at, l.cancel_reason
      from lab_orders l join patients p on p.id = l.patient_id join suppliers s on s.id = l.supplier_id join staff d on d.id = l.dentist_id
      order by l.sent_on, l.created_at, l.id`,
  },

  prescriptions: {
    title: "Prescriptions",
    description: "One row per prescribed medicine.",
    group: "Clinical",
    permission: "medical.view",
    columns: {
      rx_number: ["Number", "text"],
      issued_on: ["Date", "date"],
      ...PATIENT,
      dentist: ["Dentist", "text"],
      diagnosis: ["Diagnosis", "text"],
      medicine: ["Medicine", "text"],
      dosage: ["Dosage", "text"],
      frequency: ["Frequency", "text"],
      duration: ["Duration", "text"],
      instructions: ["Instructions", "text"],
      advice: ["Advice", "text"],
      cancelled: ["Cancelled", "text"],
    },
    query: () => sql`
      select x.rx_number, x.issued_on, ${patientColumns}, d.full_name as dentist, x.diagnosis, i.medicine, i.dosage, i.frequency, i.duration, i.instructions, x.advice,
        ${yesNo("x.deleted_at is not null")} as cancelled
      from prescription_items i join prescriptions x on x.id = i.prescription_id join patients p on p.id = x.patient_id left join staff d on d.id = x.dentist_id
      order by x.rx_number, i.sort_order, i.id`,
  },

  invoices: {
    title: "Invoices",
    description: "Totals, discounts, what was paid and what is still to be paid.",
    group: "Money",
    permission: "billing.view",
    columns: {
      invoice_number: ["Invoice", "text"],
      issue_date: ["Date", "date"],
      due_date: ["Due", "date"],
      ...PATIENT,
      dentist: ["Dentist", "text"],
      subtotal: ["Subtotal", "money"],
      item_discount_total: ["Discounts on items", "money"],
      invoice_discount_amount: ["Discount on invoice", "money"],
      total: ["Total", "money"],
      amount_paid: ["Paid", "money"],
      balance: ["Still to pay", "money"],
      status: ["Status", "text", meta(invoiceStatusMeta)],
      void_reason: ["Reason for voiding", "text"],
      notes: ["Notes", "text"],
      author: ["Created by", "text"],
    },
    query: () => sql`
      select i.invoice_number, i.issue_date, i.due_date, ${patientColumns}, d.full_name as dentist, i.subtotal, i.item_discount_total, i.invoice_discount_amount, i.total, i.amount_paid, i.balance,
        i.status, i.void_reason, i.notes, s.full_name as author
      from invoices i join patients p on p.id = i.patient_id left join staff d on d.id = i.dentist_id left join staff s on s.id = i.created_by_id
      order by i.issue_date, i.invoice_number`,
  },

  invoice_items: {
    title: "Invoice lines",
    description: "What each invoice charged for.",
    group: "Money",
    permission: "billing.view",
    columns: {
      invoice_number: ["Invoice", "text"],
      issue_date: ["Date", "date"],
      ...PATIENT,
      description: ["Description", "text"],
      teeth: ["Teeth (FDI)", "text"],
      quantity: ["Quantity", "count"],
      unit_price: ["Unit price", "money"],
      discount_amount: ["Discount", "money"],
      line_total: ["Line total", "money"],
      status: ["Invoice status", "text", meta(invoiceStatusMeta)],
    },
    query: () => sql`
      select i.invoice_number, i.issue_date, ${patientColumns}, l.description, nullif(array_to_string(l.tooth_numbers, ', '), '') as teeth, l.quantity, l.unit_price, l.discount_amount, l.line_total, i.status
      from invoice_items l join invoices i on i.id = l.invoice_id join patients p on p.id = i.patient_id
      order by i.issue_date, i.invoice_number, l.sort_order, l.id`,
  },

  payments: {
    title: "Payments",
    description: "Every payment received, voided ones included and marked.",
    group: "Money",
    permission: "billing.view",
    columns: {
      receipt_number: ["Receipt", "text"],
      paid: ["Received", "datetime"],
      ...PATIENT,
      invoice_number: ["Invoice", "text"],
      amount: ["Amount", "money"],
      method: ["Method", "text", paymentMethodLabels],
      reference: ["Reference", "text"],
      author: ["Received by", "text"],
      status: ["Status", "text", { completed: "Completed", void: "Void" }],
      void_reason: ["Reason for voiding", "text"],
      notes: ["Notes", "text"],
    },
    query: ({ at }) => sql`
      select y.receipt_number, ${at("y.paid_at")} as paid, ${patientColumns}, i.invoice_number, y.amount, y.method, y.reference, s.full_name as author, y.status, y.void_reason, y.notes
      from payments y join patients p on p.id = y.patient_id join invoices i on i.id = y.invoice_id left join staff s on s.id = y.received_by_id
      order by y.paid_at, y.receipt_number`,
  },

  discounts: {
    title: "Discounts",
    description: "Discounts given, why, and who authorised them.",
    group: "Money",
    permission: "billing.view",
    columns: {
      given: ["Given", "datetime"],
      invoice_number: ["Invoice", "text"],
      ...PATIENT,
      description: ["On", "text"],
      kind: ["Kind", "text", { percent: "Percent", fixed: "Fixed amount" }],
      value: ["Percent or amount", "quantity"],
      amount: ["Amount", "money"],
      reason: ["Reason", "text"],
      authorizer: ["Authorised by", "text"],
      superseded: ["Replaced by a later edit", "text"],
      invoice_status: ["Invoice status", "text", meta(invoiceStatusMeta)],
    },
    query: ({ at }) => sql`
      select ${at("d.created_at")} as given, i.invoice_number, ${patientColumns}, d.description, d.kind, d.value, d.amount, d.reason, s.full_name as authorizer,
        ${yesNo("d.superseded_at is not null")} as superseded, i.status as invoice_status
      from discounts d join invoices i on i.id = d.invoice_id join patients p on p.id = d.patient_id left join staff s on s.id = d.authorized_by_id
      order by d.created_at, d.id`,
  },

  expenses: {
    title: "Expenses",
    description: "What the clinic spent, by category.",
    group: "Money",
    permission: "expenses.view",
    columns: {
      expense_date: ["Date", "date"],
      category: ["Category", "text", expenseCategoryLabels],
      description: ["Description", "text"],
      paid_to: ["Paid to", "text"],
      amount: ["Amount", "money"],
      payment_method: ["Method", "text", paymentMethodLabels],
      reference: ["Reference", "text"],
      author: ["Recorded by", "text"],
    },
    query: () => sql`
      select e.expense_date, e.category, e.description, e.paid_to, e.amount, e.payment_method, e.reference, s.full_name as author
      from expenses e left join staff s on s.id = e.recorded_by_id
      where e.deleted_at is null
      order by e.expense_date, e.created_at, e.id`,
  },

  daily_closings: {
    title: "Daily closings",
    description: "Cash expected and counted at the end of each day.",
    group: "Money",
    permission: "closing.manage",
    columns: {
      closing_date: ["Day", "date"],
      opening_cash: ["Cash at the start", "money"],
      expected_cash: ["Expected", "money"],
      counted_cash: ["Counted", "money"],
      difference: ["Difference", "money"],
      notes: ["Notes", "text"],
      author: ["Closed by", "text"],
      closed: ["Closed", "datetime"],
    },
    query: ({ at }) => sql`
      select c.closing_date, c.opening_cash, c.expected_cash, c.counted_cash, c.difference, c.notes, s.full_name as author, ${at("c.closed_at")} as closed
      from daily_closings c left join staff s on s.id = c.closed_by_id
      order by c.closing_date`,
  },

  inventory: {
    title: "Inventory",
    description: "Items with stock, minimum, price and expiry date.",
    group: "Clinic",
    permission: "inventory.view",
    columns: {
      name: ["Item", "text"],
      category: ["Category", "text"],
      sku: ["SKU", "text"],
      unit: ["Unit", "text"],
      current_stock: ["In stock", "quantity"],
      min_stock: ["Minimum", "quantity"],
      purchase_price: ["Purchase price", "money"],
      supplier: ["Supplier", "text"],
      last_purchase_date: ["Last purchase", "date"],
      expiry_date: ["Expires", "date"],
      location: ["Location", "text"],
      notes: ["Notes", "text"],
      active: ["In use", "text"],
    },
    query: () => sql`
      select i.name, i.category, i.sku, i.unit, i.current_stock, i.min_stock, i.purchase_price, s.name as supplier, i.last_purchase_date, i.expiry_date, i.location, i.notes, ${yesNo("i.is_active")} as active
      from inventory i left join suppliers s on s.id = i.supplier_id
      order by i.name, i.id`,
  },

  stock_movements: {
    title: "Stock movements",
    description: "Purchases, use and corrections of every item.",
    group: "Clinic",
    permission: "inventory.view",
    columns: {
      moved: ["When", "datetime"],
      item: ["Item", "text"],
      type: ["Movement", "text", movementTypeLabels],
      quantity: ["Quantity", "quantity"],
      unit: ["Unit", "text"],
      balance_after: ["In stock after", "quantity"],
      unit_cost: ["Unit cost", "money"],
      supplier: ["Supplier", "text"],
      reference: ["Reference", "text"],
      notes: ["Notes", "text"],
      author: ["By", "text"],
    },
    query: ({ at }) => sql`
      select ${at("m.created_at")} as moved, i.name as item, m.type, m.quantity, i.unit, m.balance_after, m.unit_cost, u.name as supplier, m.reference, m.notes, s.full_name as author
      from inventory_movements m join inventory i on i.id = m.item_id left join suppliers u on u.id = m.supplier_id left join staff s on s.id = m.created_by_id
      order by m.created_at, m.id`,
  },

  suppliers: {
    title: "Suppliers",
    description: "Contact details of suppliers.",
    group: "Clinic",
    permission: "inventory.view",
    columns: {
      name: ["Supplier", "text"],
      contact_person: ["Contact", "text"],
      phone: ["Phone", "text"],
      email: ["Email", "text"],
      address: ["Address", "text"],
      notes: ["Notes", "text"],
      active: ["In use", "text"],
    },
    query: () => sql`select u.name, u.contact_person, u.phone, u.email, u.address, u.notes, ${yesNo("u.is_active")} as active from suppliers u order by u.name, u.id`,
  },

  treatments: {
    title: "Treatment catalogue",
    description: "The services offered, with standard prices.",
    group: "Clinic",
    columns: {
      name: ["Treatment", "text"],
      category: ["Category", "text", treatmentCategoryLabels],
      description: ["Description", "text"],
      standard_price: ["Standard price", "money"],
      duration_minutes: ["Minutes", "count"],
      active: ["Offered", "text"],
    },
    query: () => sql`select t.name, t.category, t.description, t.standard_price, t.duration_minutes, ${yesNo("t.is_active")} as active from treatments t order by t.sort_order, t.name`,
  },

  days_off: {
    title: "Days off",
    description: "Holidays of the clinic and dentists' leave.",
    group: "Clinic",
    permission: "appointments.view",
    columns: {
      from_date: ["First day", "date"],
      to_date: ["Last day", "date"],
      who: ["Who", "text"],
      reason: ["Reason", "text"],
      entered_by: ["Entered by", "text"],
    },
    query: () => sql`
      select o.from_date, o.to_date, coalesce(d.full_name, 'Whole clinic') as who, o.reason, s.full_name as entered_by
      from days_off o left join staff d on d.id = o.dentist_id left join staff s on s.id = o.created_by_id
      order by o.from_date, o.id`,
  },

  staff: {
    title: "Staff",
    description: "Names, roles and contact details. Never passwords.",
    group: "Clinic",
    permission: "staff.view",
    columns: {
      full_name: ["Name", "text"],
      designation: ["Designation", "text"],
      role: ["Role", "text", ROLE_LABELS],
      employment_status: ["Status", "text", meta(employmentStatusMeta)],
      phone: ["Phone", "text"],
      email: ["Email", "text"],
      joining_date: ["Joined", "date"],
      qualification: ["Qualification", "text"],
      specialization: ["Specialisation", "text"],
      registration_number: ["Registration number", "text"],
      can_sign_in: ["Can sign in", "text"],
    },
    query: () => sql`
      select s.full_name, s.designation, s.role, s.employment_status, s.phone, s.email, s.joining_date, d.qualification, d.specialization, d.registration_number, ${yesNo("s.login_enabled")} as can_sign_in
      from staff s left join doctors d on d.staff_id = s.id
      where s.deleted_at is null
      order by s.full_name, s.id`,
  },

  audit_log: {
    title: "Audit log",
    description: "Who changed, opened and exported what.",
    group: "Clinic",
    permission: "audit.view",
    columns: {
      happened: ["When", "datetime"],
      staff_name: ["Who", "text"],
      entity_type: ["Record", "text", (type) => entityLabel(type as AuditEntity)],
      summary: ["What", "text"],
      ip_address: ["IP address", "text"],
    },
    query: ({ at, closed }) => sql`
      select ${at("l.at")} as happened, l.staff_name, l.entity_type,
        case when l.entity_type = any(${sql.param(closed)}::text[]) then 'Your role does not include the details.' else l.summary end as summary, l.ip_address
      from audit_logs l
      order by l.id`,
  },
} satisfies Record<string, Dataset>;

export type DatasetKey = keyof typeof DATASETS;
export const DATASET_KEYS = Object.keys(DATASETS) as DatasetKey[];
export const DATASET_GROUPS = ["Patients", "Clinical", "Money", "Clinic"] as const satisfies readonly Dataset["group"][];

export function dataset(key: DatasetKey): Dataset {
  return DATASETS[key];
}

/** The tables someone with these permissions may export. */
export function exportableDatasets(permissions: readonly Permission[]): DatasetKey[] {
  return DATASET_KEYS.filter((key) => {
    const { permission } = dataset(key);
    return !permission || permissions.includes(permission);
  });
}
