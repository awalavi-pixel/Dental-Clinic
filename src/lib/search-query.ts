import { endOfMonth, formatDate, isDateString } from "./dates";

/** What staff type into a search box: the phrases with a meaning of their own, and escaping for text matches. */

/** Escapes the wildcards of SQL LIKE. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** The words of a search text, in lower case. */
export function wordsOf(q: string): string[] {
  return q.toLowerCase().split(/\s+/).filter(Boolean);
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function monthIndex(token: string): number {
  return token.length >= 3 ? MONTHS.findIndex((m) => m.startsWith(token)) : -1;
}

/** Recognises "December 2026", "dec 2026", "2026-12", "12/2026" → first and last day of that month. */
export function parseMonth(q: string): { from: string; to: string; label: string } | null {
  const s = q.trim().toLowerCase();
  let year: number | null = null;
  let month: number | null = null;
  const named = /^([a-z]{3,9})\.?\s+(\d{4})$/.exec(s);
  if (named && monthIndex(named[1]) >= 0) {
    month = monthIndex(named[1]) + 1;
    year = Number(named[2]);
  }
  const iso = /^(\d{4})-(\d{1,2})$/.exec(s);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
  }
  const slash = /^(\d{1,2})\/(\d{4})$/.exec(s);
  if (slash) {
    month = Number(slash[1]);
    year = Number(slash[2]);
  }
  if (!year || !month || month < 1 || month > 12 || year < 1900 || year > 2200) return null;
  const from = `${year}-${String(month).padStart(2, "0")}-01`;
  return { from, to: endOfMonth(from), label: formatDate(from, "month") };
}

/** Recognises "2026-12-20", "20/12/2026", "20 Dec 2026" and "20-Dec-2026". */
export function parseDay(q: string): string | null {
  const s = q.trim().toLowerCase();
  if (isDateString(s)) return s;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (dmy) {
    const d = `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    return isDateString(d) ? d : null;
  }
  const named = /^(\d{1,2})[\s-]+([a-z]{3,9})\.?[\s,-]+(\d{4})$/.exec(s);
  if (named) {
    const idx = monthIndex(named[2]);
    if (idx < 0) return null;
    const d = `${named[3]}-${String(idx + 1).padStart(2, "0")}-${named[1].padStart(2, "0")}`;
    return isDateString(d) ? d : null;
  }
  return null;
}

/** "age 35", "35 years", "35 yrs", "35y" → 35 */
export function parseAge(q: string): number | null {
  const m = /^(?:age\s*:?\s*(\d{1,3})|(\d{1,3})\s*(?:y|yr|yrs|year|years)(?:\s+old)?)$/i.exec(q.trim());
  const n = m ? Number(m[1] ?? m[2]) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= 120 ? n : null;
}

/** Digit variants so "0334…", "92334…" and "+92 334…" all find the same number. */
export function phoneVariants(q: string): string[] {
  const d = q.replace(/\D/g, "");
  if (d.length < 3 || d.length !== q.replace(/[\s()+-]/g, "").length) return [];
  const variants = new Set([d]);
  if (d.startsWith("92") && d.length > 4) variants.add(`0${d.slice(2)}`);
  if (d.startsWith("0") && d.length > 3) variants.add(`92${d.slice(1)}`);
  return [...variants];
}
