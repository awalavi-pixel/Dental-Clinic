"use client";
import { ErrorMessage, type ErrorPageProps } from "@/components/error-message";
import "./globals.css";

/** Replaces the whole document when not even the frame around the pages could be built, e.g. without a database. */
export default function GlobalError(props: ErrorPageProps) {
  return (
    <html lang="en">
      <body className="min-h-dvh px-4 font-sans text-sm antialiased">
        <title>Something went wrong</title>
        <main>
          <ErrorMessage {...props} />
        </main>
      </body>
    </html>
  );
}
