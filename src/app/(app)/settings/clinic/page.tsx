import type { Metadata } from "next";
import { can, getSettings, requireUser } from "@/server/auth";
import { NoAccess } from "@/components/no-access";
import { logoUrl } from "@/lib/settings";
import { SettingsHeader } from "../settings-header";
import { LogoForm } from "./logo-form";
import { ProfileForm } from "./profile-form";

export const metadata: Metadata = { title: "Clinic profile" };

export default async function ClinicProfilePage() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) return <NoAccess what="the clinic's settings" />;
  const settings = await getSettings();
  const logo = logoUrl(settings);
  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader title="Clinic profile" description="The name and contact details on the sign-in screen, in patient messages and at the top of printed documents." />
      <div className="space-y-6">
        {/* Each logo has its own address, so saving one also clears the file field. */}
        <LogoForm key={logo} logo={logo} clinicName={settings.name} />
        <ProfileForm
          defaults={{
            name: settings.name,
            tagline: settings.tagline,
            address: settings.address,
            city: settings.city,
            country: settings.country,
            phone: settings.phone,
            email: settings.email,
            website: settings.website,
            privacyPolicyUrl: settings.privacyPolicyUrl,
            termsUrl: settings.termsUrl,
            facilities: settings.facilities,
          }}
        />
      </div>
    </div>
  );
}
