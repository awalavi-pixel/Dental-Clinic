import { ShieldAlert } from "lucide-react";
import { EmptyState } from "./empty-state";
import { Card } from "./ui/card";

export function NoAccess({ what = "this page" }: { what?: string }) {
  return (
    <Card className="mx-auto mt-10 max-w-lg">
      <EmptyState
        icon={ShieldAlert}
        title="You don't have access"
        description={`Your role does not include permission to view ${what}. Ask the clinic owner if you need it.`}
      />
    </Card>
  );
}
