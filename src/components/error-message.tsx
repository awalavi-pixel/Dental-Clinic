"use client";
import { TriangleAlert } from "lucide-react";
import { EmptyState } from "./empty-state";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

export type ErrorPageProps = { error: Error & { digest?: string }; retry: () => void };

/** Shown in place of a page that failed. The code is the one the server wrote next to the error in its log. */
export function ErrorMessage({ error, retry }: ErrorPageProps) {
  return (
    <Card className="mx-auto mt-10 max-w-lg">
      <EmptyState
        icon={TriangleAlert}
        title="This page could not be opened"
        description={
          <>
            What was saved before is safe. Try again in a moment; if it keeps happening, tell the administrator
            {error.digest && (
              <>
                {" "}
                and give them this code: <span className="whitespace-nowrap font-mono">{error.digest}</span>
              </>
            )}
            .
          </>
        }
        action={
          <Button variant="brand" onClick={retry}>
            Try again
          </Button>
        }
      />
    </Card>
  );
}
