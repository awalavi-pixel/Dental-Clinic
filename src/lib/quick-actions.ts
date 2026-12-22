import { BellPlus, CalendarPlus, CreditCard, FilePlus2, Stethoscope, UserPlus, type LucideIcon } from "lucide-react";
import type { Permission } from "./permissions";

/** The everyday shortcuts offered on the dashboard and in the command palette. */
export const QUICK_ACTIONS: { label: string; href: string; icon: LucideIcon; permission: Permission }[] = [
  { label: "Register patient", href: "/patients/new", icon: UserPlus, permission: "patients.create" },
  { label: "New appointment", href: "/appointments/new", icon: CalendarPlus, permission: "appointments.manage" },
  { label: "Record treatment", href: "/treatments/record", icon: Stethoscope, permission: "clinical.write" },
  { label: "Collect payment", href: "/billing?tab=outstanding", icon: CreditCard, permission: "payments.record" },
  { label: "Create invoice", href: "/billing/invoices/new", icon: FilePlus2, permission: "billing.create" },
  { label: "Add follow-up", href: "/follow-ups?new=1", icon: BellPlus, permission: "followups.manage" },
];
