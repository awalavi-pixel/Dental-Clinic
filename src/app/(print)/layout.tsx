/**
 * Documents meant for paper. They keep a fixed light palette in either theme, so what is on screen is
 * what prints; the app's sidebar and header are left out.
 */
export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-dvh bg-slate-200/70 px-3 py-6 text-slate-900 [color-scheme:light] print:bg-white print:p-0">{children}</div>;
}
