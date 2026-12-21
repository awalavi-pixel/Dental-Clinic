import {
  BellRing,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  House,
  Images,
  Package,
  Pill,
  Receipt,
  Settings,
  Stethoscope,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Permission } from "@/lib/permissions";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Shown when the user has any of these permissions (null = everyone). */
  permission: Permission[] | null;
  badgeKey?: "appointments" | "followUps";
};

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Dashboard", icon: House, permission: null },
  { href: "/patients", label: "Patients", icon: Users, permission: ["patients.view"] },
  { href: "/appointments", label: "Appointments", icon: CalendarClock, permission: ["appointments.view"], badgeKey: "appointments" },
  { href: "/calendar", label: "Calendar", icon: CalendarDays, permission: ["appointments.view"] },
  { href: "/treatments", label: "Treatments", icon: Stethoscope, permission: ["medical.view"] },
  { href: "/dental-records", label: "Dental Records", icon: ClipboardList, permission: ["medical.view"] },
  { href: "/billing", label: "Billing & Payments", icon: Receipt, permission: ["billing.view"] },
  { href: "/follow-ups", label: "Follow-ups", icon: BellRing, permission: ["followups.manage"], badgeKey: "followUps" },
  { href: "/prescriptions", label: "Prescriptions", icon: Pill, permission: ["medical.view"] },
  { href: "/gallery", label: "Before & After", icon: Images, permission: ["documents.view"] },
  { href: "/inventory", label: "Inventory", icon: Package, permission: ["inventory.view"] },
  { href: "/expenses", label: "Expenses", icon: Wallet, permission: ["expenses.view"] },
  { href: "/reports", label: "Reports & Analytics", icon: ChartColumn, permission: ["reports.operational", "reports.financial"] },
  { href: "/staff", label: "Staff & Doctors", icon: UserCog, permission: ["staff.view"] },
  { href: "/settings", label: "Settings", icon: Settings, permission: ["settings.manage", "audit.view", "data.export"] },
];
