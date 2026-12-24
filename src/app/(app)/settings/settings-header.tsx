import Link from "@/components/link";
import { PageHeader } from "@/components/page-header";

/** Title of a settings page, with the way back to the overview. */
export function SettingsHeader(props: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <PageHeader
      eyebrow={
        <Link href="/settings" className="hover:text-foreground">
          Settings
        </Link>
      }
      {...props}
    />
  );
}
