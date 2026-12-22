"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { onNavigation, pageKey } from "@/lib/navigation";

/**
 * A slim bar along the top while the next page is on its way. It waits a moment before it appears
 * (see globals.css), so pages that open at once never flash it.
 */
export function LoadingBar() {
  const here = pageKey(usePathname(), useSearchParams());
  const [leaving, setLeaving] = useState<string | null>(null);
  useEffect(() => onNavigation((destination) => setLeaving(destination === here ? null : here)), [here]);
  if (leaving !== here) return null;
  return <div aria-hidden className="no-print fixed inset-x-0 top-0 z-50 h-0.5 origin-left animate-loading-bar bg-brand" />;
}
