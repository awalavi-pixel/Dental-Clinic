"use client";
import Link from "@/components/link";
import { ArrowLeft, Printer } from "lucide-react";

/** Screen-only bar above a printable document. */
export function PrintToolbar({ backHref, backLabel }: { backHref: string; backLabel: string }) {
  return (
    <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-3">
      <Link href={backHref} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-600 hover:text-slate-900">
        <ArrowLeft className="size-4" /> {backLabel}
      </Link>
      <button
        type="button"
        onClick={() => window.print()}
        className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#14283F] px-4 text-sm font-medium text-white shadow-sm transition hover:bg-[#1d3757]"
      >
        <Printer className="size-4" /> Print
      </button>
    </div>
  );
}
