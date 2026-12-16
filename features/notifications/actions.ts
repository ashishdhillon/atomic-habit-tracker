"use server";

/**
 * Notification inbox server actions. Each checks who is signed in, validates
 * its input with the Zod contracts and only touches that user's cards.
 *
 * `loadNotificationsAction` recomputes reminders at most once per
 * SYNC_INTERVAL_MS per user (in-memory throttle) and then returns the visible
 * cards. A failed sync is logged and the existing cards are still returned;
 * a failed read throws so the inbox can show its retry state.
 */

import { listFormationVerdicts, listHabits } from "@/features/habits/server";
import { listPets } from "@/features/pet/server";
import { listJournalEntries } from "@/features/reflection/server";
import { listTodos } from "@/features/todos/server";
import { requireUserId } from "@/lib/auth/session";
import { logger, redactUserId } from "@/lib/logger";

import { notificationClockSchema, notificationIdSchema, notificationIdsSchema, type NotificationClockInput } from "./contracts";
import type { NotificationView } from "./model/kinds";
import { localClock } from "./model/clock";
import { buildCandidates } from "./model/rules";
import {
  dismissNotifications,
  listNotifications,
  markNotificationRead,
  recordSync,
  restoreNotifications,
  shouldSync,
  syncNotifications,
} from "./server";

const log = logger.child({ module: "actions.notifications" });

async function syncFor(userId: string, input: NotificationClockInput, now: number): Promise<void> {
  const clock = localClock(now, input.day, input.hour);
  const [habits, verdicts, pets, journal, todos] = await Promise.all([
    listHabits(userId),
    listFormationVerdicts(userId),
    listPets(userId, now),
    listJournalEntries(userId),
    listTodos(userId, clock.today),
  ]);
  await syncNotifications(userId, buildCandidates({ habits, verdicts, pets, journal, todos, ...clock, now }), now);
}

export async function loadNotificationsAction(input: NotificationClockInput = {}): Promise<NotificationView[]> {
  const userId = await requireUserId();
  const clock = notificationClockSchema.parse(input);
  const now = Date.now();
  if (shouldSync(userId, now)) {
    try {
      await syncFor(userId, clock, now);
      recordSync(userId, now);
    } catch (error) {
      log.error("Notification sync failed", { event: "notifications.sync.failed", userId: redactUserId(userId), error });
    }
  }
  return listNotifications(userId, now);
}

export async function markNotificationReadAction(id: string): Promise<boolean> {
  const userId = await requireUserId();
  return markNotificationRead(userId, notificationIdSchema.parse(id), Date.now());
}

/** Dismiss or delete cards; returns the ids actually hidden (only the caller's own). */
export async function dismissNotificationsAction(ids: string[]): Promise<string[]> {
  const userId = await requireUserId();
  const hidden = await dismissNotifications(userId, notificationIdsSchema.parse(ids), Date.now());
  log.info("Notifications dismissed", { event: "notifications.dismiss", userId: redactUserId(userId), count: hidden.length });
  return hidden;
}

export async function clearNotificationsAction(): Promise<string[]> {
  const userId = await requireUserId();
  const hidden = await dismissNotifications(userId, "all", Date.now());
  log.info("Notifications cleared", { event: "notifications.clear", userId: redactUserId(userId), count: hidden.length });
  return hidden;
}

export async function restoreNotificationsAction(ids: string[]): Promise<number> {
  const userId = await requireUserId();
  return restoreNotifications(userId, notificationIdsSchema.parse(ids), Date.now());
}
