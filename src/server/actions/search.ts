"use server";
import { today } from "@/lib/dates";
import type { SearchResult } from "@/lib/search-types";
import { getSettings, requireUser } from "../auth";
import { searchEverything } from "../services/search";

export async function globalSearch(query: string): Promise<SearchResult[]> {
  const user = await requireUser();
  const settings = await getSettings();
  return searchEverything(String(query), { id: user.id, permissions: user.permissions, timeZone: settings.timezone, today: today(settings.timezone), currency: settings.currency });
}
