import { cn } from "@/lib/utils";
import type { ClinicSettings } from "@/server/services/settings";

/** The clinic's privacy policy and terms, as far as their addresses are entered in Settings. */
export function LegalLinks({ settings, className }: { settings: Pick<ClinicSettings, "privacyPolicyUrl" | "termsUrl">; className?: string }) {
  const links = [
    { label: "Privacy policy", href: settings.privacyPolicyUrl },
    { label: "Terms & conditions", href: settings.termsUrl },
  ].filter((link) => link.href !== null);
  if (links.length === 0) return null;
  return (
    <nav aria-label="Legal" className={cn("flex divide-x divide-border text-xs text-muted-foreground", className)}>
      {links.map((link) => (
        <a key={link.label} href={link.href!} target="_blank" rel="noreferrer" className="px-3 first:pl-0 last:pr-0 hover:text-foreground hover:underline">
          {link.label}
        </a>
      ))}
    </nav>
  );
}
