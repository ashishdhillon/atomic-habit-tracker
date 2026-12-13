/**
 * food.ts — how completing habits and journalling turns into pet food.
 *
 * Plain-language summary:
 *   Food is the bridge between the habit tracker and the pet ecosystem. Each day
 *   the user earns a shared pool of food by showing up: every completed habit is
 *   worth the most, and every act of reflection (a Journal entry, a habit's own
 *   journal note, or a weekly review) earns a little extra. That food is then
 *   spent feeding pets. Keeping the maths in one pure place means the client
 *   (optimistic display) and the server (authoritative spend) always agree.
 */

/** Food earned per habit completed today — the primary, highest-value loop. */
export const FOOD_PER_HABIT = 3;

/** Food earned per journalling activity (Journal entry, habit note, weekly review). */
export const FOOD_PER_JOURNAL = 1;

/** Food earned per todo completed today — a small bonus for finishing chores. */
export const FOOD_PER_TODO = 1;

/**
 * The most food todos can earn in one day. Splitting one task into many tiny
 * todos can't farm food: after 3 completed todos, extra todos earn nothing more.
 */
export const MAX_TODO_FOOD_PER_DAY = 3;

/** The raw counts of today's food-earning activities. */
export interface FoodSourceCounts {
  /** Habits checked off today. */
  habitsCompleted: number;
  /** Journal-tab entries written today. */
  journalEntries: number;
  /** Habit check-ins that carry a journal note today. */
  habitJournals: number;
  /** Weekly reviews saved/updated today. */
  weeklyReviews: number;
  /** Todos marked done today (reopening one clears its completion day). */
  todosCompleted: number;
}

/**
 * Total food earned today from all sources. Habits are worth FOOD_PER_HABIT each;
 * every reflective activity is worth FOOD_PER_JOURNAL; completed todos add
 * FOOD_PER_TODO each, but never more than MAX_TODO_FOOD_PER_DAY in total. This is
 * the "earned" half of the shared pool — the "spent" half is the sum of PetFeedLog amounts.
 */
export function earnedFoodFrom(counts: FoodSourceCounts): number {
  const reflections = counts.journalEntries + counts.habitJournals + counts.weeklyReviews;
  const todoFood = Math.min(counts.todosCompleted * FOOD_PER_TODO, MAX_TODO_FOOD_PER_DAY);
  return counts.habitsCompleted * FOOD_PER_HABIT + reflections * FOOD_PER_JOURNAL + todoFood;
}
