import { and, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { patients } from "@/lib/db/schema";
import { escapeLike, phoneVariants, wordsOf } from "@/lib/search-query";

/** How a search text matches records: shared by the header search, the pickers and every list, so the same words find the same things everywhere. */

/** Every word of the search is in the text, in any order and any case: "canal root" finds "Root Canal Treatment". */
export function hasWords(text: AnyPgColumn | SQL, q: string): SQL {
  return and(...wordsOf(q).map((word) => sql`${text} ilike ${`%${escapeLike(word)}%`}`))!;
}

/**
 * Every word of the search sounds like the start of a word in the name: "Aisha Siddiqi" finds "Ayesha
 * Siddiqui" (see name_key() in the migrations). Matches nothing when the search cannot be a name.
 */
export function soundsLike(name: SQL, q: string): SQL {
  if (!/^[a-z][a-z .'-]+$/i.test(q)) return sql`false`;
  return and(sql`length(name_key(${q})) > 2`, ...wordsOf(q).map((word) => sql`name_key(${name}) like '%' || name_key(${word}) || '%'`))!;
}

/** The phone number has the digits of the search, however either is written; nothing when the search is no number. */
export function hasNumber(phone: AnyPgColumn, q: string): SQL | undefined {
  return or(...phoneVariants(q).map((digits) => sql`regexp_replace(${phone}, '\\D', '', 'g') like ${`%${digits}%`}`));
}

/**
 * Every word of the search is in what identifies a patient: name, ID, phone numbers, email, address, CNIC
 * or guardian. Numbers match however they are written, also with spaces in them.
 */
export function identifiesPatient(q: string, searchText: AnyPgColumn | SQL = patients.searchText): SQL {
  const has = (part: string) => sql`${searchText} like ${`%${escapeLike(part)}%`}`;
  const inAnyForm = (part: string) => or(has(part), ...phoneVariants(part).map(has));
  return or(and(...wordsOf(q).map(inAnyForm)), ...phoneVariants(q).map(has))!;
}
