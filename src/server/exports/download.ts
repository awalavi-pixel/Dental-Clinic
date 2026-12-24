const TYPES = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  zip: "application/zip",
};

/** A file the browser saves. It holds clinic records, so it is never kept in a cache. */
export function downloadResponse(body: BodyInit, format: keyof typeof TYPES, name: string): Response {
  return new Response(body, {
    headers: { "Content-Type": TYPES[format], "Content-Disposition": `attachment; filename="${name}.${format}"`, "Cache-Control": "private, no-store" },
  });
}
