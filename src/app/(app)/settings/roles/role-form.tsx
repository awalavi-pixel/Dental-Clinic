"use client";
import { useState } from "react";
import { Form, SubmitButton, useAction } from "@/components/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/input";
import { DEFAULT_ROLE_PERMISSIONS, isChoiceFor, PERMISSION_GROUPS, PERMISSIONS, ROLE_LABELS, togglePermission, type ConfigurableRole, type Permission } from "@/lib/permissions";
import { pluralize } from "@/lib/utils";
import { setRolePermissionsAction } from "@/server/actions/settings";

export function RoleForm({ role, permissions, people }: { role: ConfigurableRole; permissions: Permission[]; people: string }) {
  const [granted, setGranted] = useState(permissions);
  const save = useAction(setRolePermissionsAction);
  const standard = DEFAULT_ROLE_PERMISSIONS[role];
  const differing = (a: readonly Permission[], b: readonly Permission[]) => a.filter((p) => !b.includes(p)).length + b.filter((p) => !a.includes(p)).length;
  const unsaved = differing(granted, permissions);

  return (
    <Form
      onSubmit={(e) => {
        e.preventDefault();
        save.execute(role, granted);
      }}
      className="overflow-hidden rounded-xl border border-border bg-card shadow-card"
    >
      <div className="grid gap-x-10 gap-y-7 p-5 sm:p-6 lg:grid-cols-2">
        <p className="text-[13px] text-muted-foreground lg:col-span-2">
          {people} can sign in as {ROLE_LABELS[role]}. Ticking something also ticks what it needs; changes apply from the next page they open.
        </p>
        {PERMISSION_GROUPS.map((group) => (
          <fieldset key={group.label} className="min-w-0">
            <legend className="mb-2.5 text-sm font-semibold">{group.label}</legend>
            <div className="space-y-2.5">
              {group.permissions.filter((permission) => isChoiceFor(role, permission)).map((permission) => {
                const allowed = granted.includes(permission);
                return (
                  <label key={permission} className="flex items-start gap-2.5 text-[13px]">
                    <Checkbox className="mt-0.5" checked={allowed} onChange={(e) => setGranted(togglePermission(granted, permission, e.target.checked))} />
                    <span className="min-w-0">
                      {PERMISSIONS[permission]}
                      {allowed !== standard.includes(permission) && (
                        <Badge tone={allowed ? "blue" : "amber"} className="ml-2">
                          {allowed ? "Added" : "Withdrawn"}
                        </Badge>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
      <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-card px-5 py-3 sm:px-6">
        <p className="mr-auto text-xs text-muted-foreground" role="status">
          {unsaved > 0 ? `${pluralize(unsaved, "change")} not saved` : differing(granted, standard) > 0 ? "Differs from the standard permissions" : "Standard permissions"}
        </p>
        {differing(granted, standard) > 0 && (
          <Button type="button" variant="outline" onClick={() => setGranted(standard)} disabled={save.pending}>
            Back to standard
          </Button>
        )}
        <SubmitButton pending={save.pending} disabled={unsaved === 0} variant="brand">
          Save
        </SubmitButton>
      </div>
    </Form>
  );
}
