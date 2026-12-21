import "server-only";
import type { ReactElement } from "react";
import { Font, renderToBuffer, type DocumentProps } from "@react-pdf/renderer";

// Wrap whole words only: hyphenating emails, receipt numbers and names makes them unreadable.
Font.registerHyphenationCallback((word) => [word]);

/** Renders a react-pdf document as an inline PDF response that browsers and proxies must not cache. */
export async function pdfResponse(document: ReactElement<DocumentProps>, filename: string): Promise<Response> {
  const buffer = await renderToBuffer(document);
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
