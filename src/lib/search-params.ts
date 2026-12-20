import { z } from "zod";
import { isDateString } from "./dates";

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
