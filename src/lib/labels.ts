/** Human-readable labels and badge tones for database enum values. */
export type Tone = "neutral" | "blue" | "green" | "amber" | "red" | "violet" | "cyan";

type Meta = { label: string; tone: Tone };

export const appointmentStatusMeta: Record<string, Meta> = {
  scheduled: { label: "Scheduled", tone: "neutral" },
  confirmed: { label: "Confirmed", tone: "violet" },
  arrived: { label: "Arrived", tone: "green" },
  in_treatment: { label: "In Treatment", tone: "blue" },
  completed: { label: "Completed", tone: "cyan" },
  cancelled: { label: "Cancelled", tone: "red" },
  no_show: { label: "No Show", tone: "amber" },
};

export const invoiceStatusMeta: Record<string, Meta> = {
  unpaid: { label: "Unpaid", tone: "red" },
  partially_paid: { label: "Partially paid", tone: "amber" },
  paid: { label: "Paid", tone: "green" },
  void: { label: "Void", tone: "neutral" },
};

export const followUpDisplayMeta: Record<string, Meta> = {
  upcoming: { label: "Upcoming", tone: "blue" },
  due_today: { label: "Due Today", tone: "amber" },
  overdue: { label: "Overdue", tone: "red" },
  completed: { label: "Completed", tone: "green" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/** A pending follow-up shows as upcoming, due today or overdue; the stored status stays "pending". */
export function followUpDisplayStatus(row: { status: string; dueDate: string }, today: string): keyof typeof followUpDisplayMeta {
  if (row.status === "completed" || row.status === "cancelled") return row.status;
  if (row.dueDate < today) return "overdue";
  return row.dueDate === today ? "due_today" : "upcoming";
}

export const priorityMeta: Record<string, Meta> = {
  low: { label: "Low", tone: "neutral" },
  normal: { label: "Normal", tone: "blue" },
  high: { label: "High", tone: "amber" },
  urgent: { label: "Urgent", tone: "red" },
};

export const planStatusMeta: Record<string, Meta> = {
  proposed: { label: "Proposed", tone: "violet" },
  accepted: { label: "Accepted", tone: "blue" },
  in_progress: { label: "In progress", tone: "amber" },
  completed: { label: "Completed", tone: "green" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const planItemStatusMeta: Record<string, Meta> = {
  planned: { label: "Planned", tone: "violet" },
  in_progress: { label: "In progress", tone: "amber" },
  completed: { label: "Completed", tone: "green" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const visitStatusMeta: Record<string, Meta> = {
  in_progress: { label: "In progress", tone: "amber" },
  completed: { label: "Completed", tone: "green" },
};

export const treatmentRecordStatusMeta: Record<string, Meta> = {
  completed: { label: "Completed", tone: "green" },
  in_progress: { label: "In progress", tone: "amber" },
};

export const paymentStatusMeta: Record<string, Meta> = {
  completed: { label: "Received", tone: "green" },
  void: { label: "Void", tone: "neutral" },
};

export const commStatusMeta: Record<string, Meta> = {
  logged: { label: "Logged", tone: "neutral" },
  queued: { label: "Queued", tone: "blue" },
  sent: { label: "Sent", tone: "green" },
  delivered: { label: "Delivered", tone: "green" },
  failed: { label: "Failed", tone: "red" },
};

export const reminderStatusMeta: Record<string, Meta> = {
  pending: { label: "Pending", tone: "blue" },
  sent: { label: "Sent", tone: "green" },
  failed: { label: "Failed", tone: "red" },
  skipped: { label: "Skipped", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/** Durations offered when booking (minutes). */
export const APPOINTMENT_DURATIONS = [15, 20, 30, 45, 60, 90, 120, 180];

export const appointmentSourceLabels: Record<string, string> = {
  phone: "Phone call",
  walk_in: "Walk-in",
  whatsapp: "WhatsApp",
  in_person: "At reception",
  website: "Website",
  follow_up: "Follow-up",
  referral: "Referral",
};

export const communicationPurposeLabels: Record<string, string> = {
  appointment_reminder: "Appointment reminder",
  follow_up: "Follow-up",
  payment_reminder: "Payment reminder",
  lab_work: "Lab work",
  recall: "Recall",
  general: "General",
};

export const paymentMethodLabels: Record<string, string> = {
  cash: "Cash",
  bank_transfer: "Bank Transfer",
  card: "Debit/Credit Card",
  jazzcash: "JazzCash",
  easypaisa: "Easypaisa",
  other: "Other",
};

export const genderLabels: Record<string, string> = { male: "Male", female: "Female", other: "Other" };

export const patientCategoryLabels: Record<string, string> = {
  regular: "Regular",
  vip: "VIP",
  staff_family: "Staff / Family",
  corporate: "Corporate",
  charity: "Welfare",
};

export const registrationSourceLabels: Record<string, string> = {
  walk_in: "Walk-in",
  referral: "Referral",
  phone: "Phone call",
  whatsapp: "WhatsApp",
  facebook: "Facebook",
  instagram: "Instagram",
  google: "Google",
  website: "Website",
  other: "Other",
};

export const treatmentCategoryLabels: Record<string, string> = {
  general: "General Dentistry",
  preventive: "Preventive",
  restorative: "Restorative",
  endodontics: "Endodontics",
  cosmetic: "Cosmetic",
  orthodontics: "Orthodontics",
  prosthodontics: "Prosthodontics",
  surgery: "Oral & Maxillofacial Surgery",
  pediatric: "Pediatric",
  periodontics: "Periodontics",
  diagnostic: "Diagnostic",
  other: "Other",
};

export const toothConditionMeta: Record<string, { label: string; color: string }> = {
  healthy: { label: "Healthy", color: "#94a3b8" },
  decayed: { label: "Decayed", color: "#ef4444" },
  filled: { label: "Filled", color: "#3b82f6" },
  missing: { label: "Missing", color: "#64748b" },
  extracted: { label: "Extracted", color: "#475569" },
  crown: { label: "Crown", color: "#f59e0b" },
  root_canal: { label: "Root Canal", color: "#a855f7" },
  implant: { label: "Implant", color: "#14b8a6" },
  bridge: { label: "Bridge", color: "#eab308" },
  veneer: { label: "Veneer", color: "#ec4899" },
  fractured: { label: "Fractured", color: "#f97316" },
  impacted: { label: "Impacted", color: "#8b5cf6" },
  mobile: { label: "Mobile", color: "#06b6d4" },
  other: { label: "Other", color: "#10b981" },
};

export const expenseCategoryLabels: Record<string, string> = {
  rent: "Rent",
  electricity: "Electricity",
  salaries: "Salaries",
  equipment: "Equipment",
  dental_supplies: "Dental Supplies",
  laboratory: "Dental Laboratory",
  maintenance: "Maintenance",
  marketing: "Marketing",
  internet: "Internet",
  utilities: "Other Utilities",
  other: "Other",
};

export const documentCategoryLabels: Record<string, string> = {
  xray: "X-ray",
  report: "Medical report",
  photo_before: "Before photo",
  photo_after: "After photo",
  prescription: "Prescription",
  consent: "Consent form",
  other: "Other",
};

export const movementTypeLabels: Record<string, string> = {
  purchase: "Purchase",
  usage: "Used",
  adjustment_in: "Count correction (+)",
  adjustment_out: "Count correction (−)",
  return: "Returned to supplier",
  expired: "Expired",
  damaged: "Damaged",
};

export const commChannelLabels: Record<string, string> = {
  whatsapp: "WhatsApp",
  sms: "SMS",
  phone: "Phone call",
  email: "Email",
  in_person: "In person",
};

export const consentTypeLabels: Record<string, string> = {
  treatment: "Treatment consent",
  marketing_photos: "Photo use for marketing",
  data_processing: "Data processing",
};

export const MEDICAL_CONDITIONS = [
  "Diabetes",
  "Hypertension",
  "Heart disease",
  "Asthma",
  "Hepatitis B",
  "Hepatitis C",
  "HIV",
  "Bleeding disorder",
  "Epilepsy",
  "Kidney disease",
  "Thyroid disorder",
  "Pregnancy",
  "Smoker / tobacco use",
  "On blood thinners",
] as const;

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

export const employmentStatusMeta: Record<string, Meta> = {
  active: { label: "Active", tone: "green" },
  on_leave: { label: "On leave", tone: "amber" },
  inactive: { label: "Inactive", tone: "neutral" },
};
