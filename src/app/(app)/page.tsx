import { requireUser } from "@/server/auth";
import { PageHeader } from "@/components/page-header";

export default async function DashboardPage() {
  const user = await requireUser();
  return <PageHeader title={`Welcome, ${user.fullName}`} description="Dashboard under construction." />;
}
