"use server";
import { and, eq, isNull } from "drizzle-orm";
import { refresh } from "next/cache";
import { db } from "@/lib/db";
import { notifications } from "@/lib/db/schema";
import { requireUser } from "../auth";

export async function markNotificationRead(id: string): Promise<void> {
  const user = await requireUser();
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, id), eq(notifications.staffId, user.id), isNull(notifications.readAt)));
  refresh();
}

export async function markAllNotificationsRead(): Promise<void> {
  const user = await requireUser();
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.staffId, user.id), isNull(notifications.readAt)));
  refresh();
}
