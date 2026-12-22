"use client";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** Tells people at once when their device loses its connection, before they type something that cannot be saved. */
export function ConnectionStatus() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  return (
    <span role="status" className="inline-flex items-center gap-2">
      <span className={cn("size-2 rounded-full", online ? "bg-success shadow-[0_0_0_3px_color-mix(in_srgb,var(--success)_20%,transparent)]" : "bg-danger shadow-[0_0_0_3px_color-mix(in_srgb,var(--danger)_20%,transparent)]")} />
      {online ? "System online" : "No connection. Nothing can be saved until it is back."}
    </span>
  );
}
