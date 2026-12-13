import "server-only";

/**
 * Pet food repository - the shared daily food pool. Food is EARNED from today's
 * habit completions and journalling, and SPENT by feeding any pet (tracked via
 * `PetFeedLog` rows), so `available = earned - used`.
 */

import { db as defaultDb } from "@/lib/db/client";
import { validateDatabaseUrl } from "@/lib/db/config";

import { earnedFoodFrom } from "../model/food";
import type { DbClient } from "./pet-mapper";

/** Sum of all feeds spent by a user today — the consumed half of the food pool. */
export async function countFeedsUsedToday(userId: string, dateKey: string, db: DbClient = defaultDb): Promise<number> {
  validateDatabaseUrl();
  const aggregate = await db.petFeedLog.aggregate({
    _sum: { amount: true },
    where: { userId, dateKey },
  });
  return aggregate._sum.amount ?? 0;
}

/**
 * Feeds spent on each of the given days, in one query. Days with no feeds are
 * absent. The page loads the few days the user's own "today" could be, and the
 * browser picks its day, so the pool matches what feeding will check.
 */
export async function countFeedsUsedByDay(
  userId: string,
  dateKeys: readonly string[],
  db: DbClient = defaultDb,
): Promise<Record<string, number>> {
  validateDatabaseUrl();
  const groups = await db.petFeedLog.groupBy({
    by: ["dateKey"],
    _sum: { amount: true },
    where: { userId, dateKey: { in: [...dateKeys] } },
  });
  return Object.fromEntries(groups.map((group) => [group.dateKey, group._sum.amount ?? 0]));
}

/** Count habits the user completed today — the primary half of the food pool. */
async function countCompletedHabitsToday(userId: string, dateKey: string, db: DbClient): Promise<number> {
  return db.habitCheckIn.count({ where: { userId, dateKey, done: true } });
}

/**
 * The UTC window [start, end) of one YYYY-MM-DD day. Weekly reviews have no day
 * of their own, so each earns food only on the UTC date it was first saved
 * (`reviewFoodDayKey`), and this window finds exactly those reviews.
 */
function utcDayWindow(dateKey: string): { start: Date; end: Date } {
  const start = new Date(`${dateKey}T00:00:00.000Z`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

/**
 * Total food the user has EARNED today across every source: completed habits
 * (worth the most) plus reflective activities (Journal entries, habit journal
 * notes, and weekly reviews) — each worth a little extra. This is the authoritative
 * server-side mirror of the pure `earnedFoodFrom` formula the client also uses.
 */
export async function countEarnedFoodToday(
  userId: string,
  dateKey: string,
  db: DbClient = defaultDb,
): Promise<number> {
  validateDatabaseUrl();
  // Every source is counted for the same day the feed is checked against.
  const { start, end } = utcDayWindow(dateKey);

  const [habitsCompleted, journalEntries, habitJournals, weeklyReviews, todosCompleted] = await Promise.all([
    countCompletedHabitsToday(userId, dateKey, db),
    db.journalEntry.count({ where: { userId, dateKey } }),
    // A habit check-in counts as journalling only when it actually carries a note.
    db.habitCheckIn.count({ where: { userId, dateKey, journal: { not: null } } }),
    // Weekly reviews have no dateKey: each counts once, on the UTC day it was first saved.
    db.weeklyReview.count({ where: { userId, createdAt: { gte: start, lt: end } } }),
    // Todos finished today. Reopening a todo clears completedOn, so its food is withdrawn.
    db.todo.count({ where: { userId, status: "done", completedOn: dateKey } }),
  ]);

  return earnedFoodFrom({ habitsCompleted, journalEntries, habitJournals, weeklyReviews, todosCompleted });
}
