import Link from "@/components/link";
import { SearchX } from "lucide-react";
import { EmptyState } from "./empty-state";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

export function NotFoundMessage() {
  return (
    <Card className="mx-auto mt-10 max-w-lg">
      <EmptyState
        icon={SearchX}
        title="Nothing here"
        description="The address is wrong, or what it showed no longer exists."
        action={
          <Button variant="brand" asChild>
            <Link href="/">Go to the dashboard</Link>
          </Button>
        }
      />
    </Card>
  );
}
