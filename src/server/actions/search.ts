"use server";
import { today } from "@/lib/dates";
import type { SearchResponse } from "@/lib/search-types";
import { getSettings, requireUser } from "../auth";
import { searchEverything } from "../services/search";

export async function globalSearch(query: string): Promise<SearchResponse> {
  const user = await requireUser();
  const settings = await getSettings();
  return searchEverything(String(query), { permissions: user.permissions, timeZone: settings.timezone, today: today(settings.timezone), currency: settings.currency });
}
