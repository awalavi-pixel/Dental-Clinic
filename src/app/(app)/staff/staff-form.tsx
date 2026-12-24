"use client";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Field, Form, FormSection, SubmitButton, useActionForm } from "@/components/form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { RolePermissionList } from "@/components/role-permissions";
import { ROLE_LABELS, ROLES, type Permission, type Role } from "@/lib/permissions";
import { CALENDAR_COLOR_NAMES, CALENDAR_COLORS, EMPLOYMENT_STATUSES, type EmploymentStatus } from "@/lib/staff";
import { employmentStatusMeta } from "@/lib/labels";
import { createStaffAction, updateStaffAction } from "@/server/actions/staff";
import { TemporaryPasswordDialog } from "./staff-actions";

export type StaffFormDefaults = {
  id?: string;
  fullName?: string;
  designation?: string | null;
  role?: Role;
  phone?: string | null;
  email?: string | null;
  joiningDate?: string | null;
  employmentStatus?: EmploymentStatus;
  notes?: string | null;
  isDentist?: boolean;
  qualification?: string | null;
  specialization?: string | null;
  registrationNumber?: string | null;
  calendarColor?: string | null;
  acceptingAppointments?: boolean | null;
};

type Issued = { id: string; name: string; email: string; password: string };

export function StaffForm({
  mode,
  defaults,
  assignableRoles,
  rolePermissions,
  self,
}: {
  mode: "create" | "edit";
  defaults: StaffFormDefaults;
  /** Only the owner can give the owner role. */
  assignableRoles: readonly Role[];
  rolePermissions: Record<Role, Permission[]>;
  /** Editing one's own record: the role and an inactive status are locked. */
  self: boolean;
}) {
  const router = useRouter();
  const [role, setRole] = useState<Role | "">(defaults.role ?? "");
  const [treats, setTreats] = useState(defaults.isDentist ?? false);
  const [issued, setIssued] = useState<Issued | null>(null);
  const submitted = useRef<FormData>(null);
  const profilePath = (id: string) => `/staff/${id}`;

  const form = useActionForm<{ id?: string; temporaryPassword: string | null } | undefined>(
    mode === "create" ? createStaffAction : updateStaffAction.bind(null, defaults.id!),
    {
      onSuccess: (result) => {
        const id = result.data?.id ?? defaults.id!;
        const password = result.data?.temporaryPassword;
        if (password && submitted.current) {
          setIssued({ id, name: String(submitted.current.get("fullName")), email: String(submitted.current.get("email")), password });
        } else {
          router.push(profilePath(id));
        }
      },
    },
  );

  const dentistForced = role === "dentist";
  const showDentist = dentistForced || treats;
  const color = CALENDAR_COLORS.find((c) => c === defaults.calendarColor) ?? CALENDAR_COLORS[0];

  return (
    <>
      <Form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submitted.current = new FormData(e.currentTarget);
          form.submit(submitted.current);
        }}
        className="space-y-6"
      >
        <div className="rounded-xl border border-border bg-card p-5 shadow-card sm:p-6">
          <FormSection title="Person" description="Only the name, role and status are required.">
            <Field label="Full name" htmlFor="fullName" required error={form.error("fullName")} className="sm:col-span-2">
              <Input id="fullName" name="fullName" defaultValue={defaults.fullName} autoFocus={mode === "create"} autoComplete="off" />
            </Field>
            <Field label="Designation" htmlFor="designation" error={form.error("designation")} hint="As it should appear on prescriptions and invoices, e.g. General Dentist">
              <Input id="designation" name="designation" defaultValue={defaults.designation ?? ""} />
            </Field>
            <Field label="Joining date" htmlFor="joiningDate" error={form.error("joiningDate")}>
              <Input id="joiningDate" name="joiningDate" type="date" defaultValue={defaults.joiningDate ?? ""} />
            </Field>
            <Field label="Phone" htmlFor="phone" error={form.error("phone")}>
              <Input id="phone" name="phone" type="tel" inputMode="tel" placeholder="03xx-xxxxxxx" defaultValue={defaults.phone ?? ""} />
            </Field>
            <Field label="Email" htmlFor="email" error={form.error("email")} hint="Also the sign-in name for people who can sign in">
              <Input id="email" name="email" type="email" autoComplete="off" defaultValue={defaults.email ?? ""} />
            </Field>
            <Field
              label="Employment status"
              htmlFor="employmentStatus"
              required
              error={form.error("employmentStatus")}
              hint={self ? "You cannot make your own account inactive." : "Inactive staff cannot sign in and are left out of dentist lists."}
            >
              <Select id="employmentStatus" name="employmentStatus" defaultValue={defaults.employmentStatus ?? "active"}>
                {EMPLOYMENT_STATUSES.map((s) => (
                  <option key={s} value={s} disabled={self && s === "inactive"}>
                    {employmentStatusMeta[s].label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Internal notes" htmlFor="notes" error={form.error("notes")} hint="Seen only by people who manage staff." className="sm:col-span-2">
              <Textarea id="notes" name="notes" rows={2} defaultValue={defaults.notes ?? ""} />
            </Field>
          </FormSection>

          <FormSection title="Role" description="The role decides what this person can see and do. The owner can change what each role allows in Settings.">
            <Field label="Role" htmlFor="role" required error={form.error("role")} hint={self ? "You cannot change your own role." : undefined}>
              {self && <input type="hidden" name="role" value={defaults.role} />}
              <Select id="role" name={self ? undefined : "role"} disabled={self} value={role} onChange={(e) => setRole(e.target.value as Role | "")}>
                <option value="" disabled>
                  Choose a role
                </option>
                {ROLES.filter((r) => assignableRoles.includes(r) || r === defaults.role).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </Select>
            </Field>
            {role && (
              <div className="rounded-lg border border-border bg-subtle/60 p-4 sm:col-span-2">
                <p className="mb-3 text-[13px] font-medium">What a {ROLE_LABELS[role]} can do</p>
                <RolePermissionList role={role} permissions={rolePermissions[role]} />
              </div>
            )}
          </FormSection>

          <FormSection title="Dentist profile" description="Dentists appear in the appointment book, on treatment records, prescriptions and invoices, and in dentist reports.">
            <label className="flex items-start gap-2.5 text-[13px] sm:col-span-2">
              <Checkbox name="treatsPatients" checked={showDentist} disabled={dentistForced} onChange={(e) => setTreats(e.target.checked)} className="mt-0.5" />
              <span>
                <span className="font-medium">Treats patients</span>
                <span className="block text-xs text-muted-foreground">
                  {dentistForced ? "Everyone with the Dentist role treats patients." : "Turn on for an owner or manager who also sees patients."}
                </span>
              </span>
            </label>
            {/* Kept in the form while hidden, so turning the profile off and on again keeps what was typed. */}
            <div hidden={!showDentist} className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
              <Field label="Qualification" htmlFor="qualification" error={form.error("qualification")} hint="e.g. BDS, RDS">
                <Input id="qualification" name="qualification" defaultValue={defaults.qualification ?? ""} />
              </Field>
              <Field label="Specialisation" htmlFor="specialization" error={form.error("specialization")}>
                <Input id="specialization" name="specialization" defaultValue={defaults.specialization ?? ""} />
              </Field>
              <Field label="PMDC registration no." htmlFor="registrationNumber" error={form.error("registrationNumber")}>
                <Input id="registrationNumber" name="registrationNumber" defaultValue={defaults.registrationNumber ?? ""} />
              </Field>
              <Field label="Calendar colour" error={form.error("calendarColor")}>
                <div role="radiogroup" aria-label="Calendar colour" className="flex flex-wrap gap-2 py-1">
                  {CALENDAR_COLORS.map((c) => (
                    <label key={c} className="cursor-pointer" title={CALENDAR_COLOR_NAMES[c]}>
                      <input type="radio" name="calendarColor" value={c} defaultChecked={c === color} aria-label={CALENDAR_COLOR_NAMES[c]} className="peer sr-only" />
                      <span
                        aria-hidden
                        className="block size-7 rounded-full ring-2 ring-transparent ring-offset-2 ring-offset-card transition peer-checked:ring-foreground peer-focus-visible:ring-brand"
                        style={{ backgroundColor: c }}
                      />
                    </label>
                  ))}
                </div>
              </Field>
              <label className="flex items-start gap-2.5 text-[13px] sm:col-span-2">
                <Checkbox name="acceptingAppointments" defaultChecked={defaults.acceptingAppointments ?? true} className="mt-0.5" />
                <span>
                  <span className="font-medium">Accepting appointments</span>
                  <span className="block text-xs text-muted-foreground">Turn off to stop new bookings, for example during leave. Existing appointments stay.</span>
                </span>
              </label>
            </div>
          </FormSection>

          {mode === "create" && (
            <FormSection title="Sign-in" description="People sign in with their email address. Staff who only need to appear in records do not need sign-in.">
              <label className="flex items-start gap-2.5 text-[13px] sm:col-span-2">
                <Checkbox name="loginEnabled" defaultChecked className="mt-0.5" />
                <span>
                  <span className="font-medium">Can sign in</span>
                  <span className="block text-xs text-muted-foreground">
                    A temporary password is shown once after saving. Give it to them in person; they choose their own password the first time they sign in.
                  </span>
                </span>
              </label>
              {form.error("loginEnabled") && <p className="text-xs text-danger">{form.error("loginEnabled")}</p>}
            </FormSection>
          )}
        </div>

        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" asChild>
            <Link href={defaults.id ? profilePath(defaults.id) : "/staff"}>Cancel</Link>
          </Button>
          <SubmitButton pending={form.pending} variant="brand">
            {mode === "create" ? "Add staff member" : "Save changes"}
          </SubmitButton>
        </div>
      </Form>

      {issued && (
        <TemporaryPasswordDialog
          name={issued.name}
          email={issued.email}
          password={issued.password}
          onClose={() => router.push(profilePath(issued.id))}
        />
      )}
    </>
  );
}
