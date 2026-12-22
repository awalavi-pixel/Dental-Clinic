"use client";
import { Field, FormSection, useActionForm } from "@/components/form";
import { Input, Textarea } from "@/components/ui/input";
import { updateProfileAction } from "@/server/actions/settings";
import { SettingsForm } from "../settings-form";

type Defaults = {
  name: string;
  tagline: string | null;
  address: string;
  city: string | null;
  country: string | null;
  phone: string;
  email: string | null;
  website: string | null;
  privacyPolicyUrl: string | null;
  termsUrl: string | null;
  facilities: string[];
};

export function ProfileForm({ defaults }: { defaults: Defaults }) {
  const form = useActionForm(updateProfileAction);
  return (
    <SettingsForm form={form}>
      <FormSection title="Name">
        <Field label="Clinic name" htmlFor="name" required error={form.error("name")} className="sm:col-span-2">
          <Input id="name" name="name" defaultValue={defaults.name} />
        </Field>
        <Field label="Tagline" htmlFor="tagline" error={form.error("tagline")} hint="Under the name on the sign-in screen and on documents." className="sm:col-span-2">
          <Input id="tagline" name="tagline" defaultValue={defaults.tagline ?? ""} />
        </Field>
      </FormSection>
      <FormSection title="Contact" description="Printed at the top of invoices, receipts and prescriptions. Patients also see the phone number in messages.">
        <Field label="Address" htmlFor="address" required error={form.error("address")} className="sm:col-span-2">
          <Input id="address" name="address" defaultValue={defaults.address} />
        </Field>
        <Field label="City" htmlFor="city" error={form.error("city")}>
          <Input id="city" name="city" defaultValue={defaults.city ?? ""} />
        </Field>
        <Field label="Country" htmlFor="country" error={form.error("country")}>
          <Input id="country" name="country" defaultValue={defaults.country ?? ""} />
        </Field>
        <Field label="Phone" htmlFor="phone" required error={form.error("phone")}>
          <Input id="phone" name="phone" type="tel" inputMode="tel" defaultValue={defaults.phone} />
        </Field>
        <Field label="Email" htmlFor="email" error={form.error("email")}>
          <Input id="email" name="email" type="email" defaultValue={defaults.email ?? ""} />
        </Field>
        <Field label="Website" htmlFor="website" error={form.error("website")} className="sm:col-span-2">
          <Input id="website" name="website" inputMode="url" placeholder="www.example.com" defaultValue={defaults.website ?? ""} />
        </Field>
      </FormSection>
      <FormSection title="Facilities" description="Shown on the sign-in screen.">
        <Field label="Facilities" htmlFor="facilities" error={form.error("facilities")} hint="One per line." className="sm:col-span-2">
          <Textarea id="facilities" name="facilities" rows={4} defaultValue={defaults.facilities.join("\n")} />
        </Field>
      </FormSection>
      <FormSection title="Legal pages" description="Linked at the bottom of every screen once you enter their addresses.">
        <Field label="Privacy policy" htmlFor="privacyPolicyUrl" error={form.error("privacyPolicyUrl")} className="sm:col-span-2">
          <Input id="privacyPolicyUrl" name="privacyPolicyUrl" type="url" placeholder="https://" defaultValue={defaults.privacyPolicyUrl ?? ""} />
        </Field>
        <Field label="Terms & conditions" htmlFor="termsUrl" error={form.error("termsUrl")} className="sm:col-span-2">
          <Input id="termsUrl" name="termsUrl" type="url" placeholder="https://" defaultValue={defaults.termsUrl ?? ""} />
        </Field>
      </FormSection>
    </SettingsForm>
  );
}
