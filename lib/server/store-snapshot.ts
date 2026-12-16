import "server-only";

/**
 * Store snapshot — the server-side composition root for the client store.
 *
 * `app/(root)/layout.tsx` (and the `/api/v1/export` backup route) call
 * `getStoreSnapshot` once per request to load everything the signed-in user's
 * screens need. It only stitches together each feature's public `server`
 * entry point, so no single feature has to know about all the others.
 */

import { listFormationVerdicts, listHabits } from "@/features/habits/server";
import { countFeedsUsedByDay, getCareStatusByDay, listPets } from "@/features/pet/server";
import { db as defaultDb } from "@/lib/db/client";
import { validateDatabaseUrl } from "@/lib/db/config";
import { todayKey } from "@/lib/helpers";
import { logger, redactUserId } from "@/lib/logger";
import { possibleUserDays } from "@/lib/server/user-day";
import {
  getIdentity,
  getWeeklyReview,
  listCompletedLessons,
  listJournalEntries,
  listWeeklyReviews,
} from "@/features/reflection/server";
import { getPreferences } from "@/features/settings/server";
import {
  countOlderDoneTodosByIdentity,
  doneHistoryStart,
  hasOlderDoneTodos,
  hasTodosAwaitingCompaction,
  listDoneMonthSummaries,
  listTodos,
} from "@/features/todos/server";
import type { StoreSnapshot } from "@/lib/types";

type DbClient = typeof defaultDb;

// Keep the original module name so existing log queries and dashboards still match.
const log = logger.child({ module: "repo.reflection" });

export async function getStoreSnapshot(userId: string, weekStartKey: string, db: DbClient = defaultDb): Promise<StoreSnapshot> {
  log.debug("Getting store snapshot", {
    event: "repo.snapshot.get",
    userId: redactUserId(userId),
    weekStartKey,
  });
  validateDatabaseUrl();

  // The pet ecosystem decays in real time and is funded by today's habit
  // completions, so we load it against "now" and today's date key. Todos use
  // the same day key to decide which recently completed todos to include.
  const now = Date.now();
  const petsDateKey = todayKey();

  const [habits, journal, identity, weeklyReview, weeklyReviews, completedLessons, formationVerdicts, preferences, pets, petFeedsUsedByDay, petCareByDay, todos, olderTodoIdentityCounts, olderDoneTodos, doneMonths, cleanupPending] = await Promise.all([
    listHabits(userId, db),
    listJournalEntries(userId, db),
    getIdentity(userId, db),
    getWeeklyReview(userId, weekStartKey, db),
    listWeeklyReviews(userId, db),
    listCompletedLessons(userId, db),
    listFormationVerdicts(userId, db),
    getPreferences(userId, db),
    listPets(userId, now, db),
    // Feeds for every day the browser's "today" could be; the browser picks its own.
    countFeedsUsedByDay(userId, possibleUserDays(), db),
    // Care allowances and world supplies for the same candidate days.
    getCareStatusByDay(userId, possibleUserDays(), db),
    // Open todos plus those completed in the last 30 days.
    listTodos(userId, petsDateKey, db),
    // Done todos older than that window, only as per-identity counts.
    countOlderDoneTodosByIdentity(userId, petsDateKey, db),
    hasOlderDoneTodos(userId, petsDateKey, db),
    // Done todos past the 90-day retention window: monthly totals, and whether
    // some still await the cleanup (the Done list then offers a backup first).
    listDoneMonthSummaries(userId, db),
    hasTodosAwaitingCompaction(userId, petsDateKey, db),
  ]);

  return {
    habits,
    journal,
    identity,
    weeklyReview,
    weeklyReviews,
    completedLessons,
    formationVerdicts,
    preferences,
    pets,
    petFeedsUsedByDay,
    petCareByDay,
    todos,
    olderTodoIdentityCounts,
    todoHistoryStart: doneHistoryStart(petsDateKey),
    hasOlderDoneTodos: olderDoneTodos,
    doneHistory: { months: doneMonths, cleanupPending },
  };
}
