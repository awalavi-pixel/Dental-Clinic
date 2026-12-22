import { z } from "zod";
import { isDateString, startOfMonth, type DateRange, type DateString } from "./dates";

export type SearchParams = Record<string, string | string[] | undefined>;

/** First non-empty value of a query-string parameter. */
export function readParam(params: SearchParams, key: string): string | undefined {
  const raw = params[key];
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  return value ? value : undefined;
}

export function readEnum<T extends string>(params: SearchParams, key: string, values: readonly T[]): T | undefined {
  const value = readParam(params, key);
  return values.includes(value as T) ? (value as T) : undefined;
}

export function readDate(params: SearchParams, key: string): string | undefined {
  const value = readParam(params, key);
  return value && isDateString(value) ? value : undefined;
}

/**
 * The period of a list: the dates in the address, or else the month up to today. With `allDates` that
 * default does not apply, so that a search finds a record of any age.
 */
export function readPeriod(params: SearchParams, today: DateString, allDates = false): Partial<DateRange> {
  const [from, to] = [readDate(params, "from"), readDate(params, "to")];
  return allDates ? { from, to } : { from: from ?? startOfMonth(to ?? today), to: to ?? today };
}

export function readUuid(params: SearchParams, key: string): string | undefined {
  const value = readParam(params, key);
  return value && z.uuid().safeParse(value).success ? value : undefined;
}

export function readPage(params: SearchParams): number {
  const page = Number(readParam(params, "page"));
  return Number.isInteger(page) && page > 0 ? page : 1;
}

/** Flattens params to single values, for building sort and pagination links. */
export function flatParams(params: SearchParams): Record<string, string | undefined> {
  return Object.fromEntries(Object.keys(params).map((k) => [k, readParam(params, k)]));
}

/** A link to a page with these filters; empty ones are left out. */
export function filteredHref(path: string, params: Record<string, string | undefined>): string {
  const query = new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])));
  return query.size ? `${path}?${query}` : path;
}

/**
 * The page of this application to open next, as given in a link; the dashboard for anything that leads
 * to another site. Browsers decide where a path like "/\example.com" leads, so it is resolved the way they do.
 */
export function ownPath(value: string | undefined): string {
  if (!value?.startsWith("/")) return "/";
  return URL.parse(value, "http://own.invalid")?.host === "own.invalid" ? value : "/";
}
