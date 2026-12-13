/**
 * Identity progress — pure helpers that group habits, check-in votes and
 * weekly reviews by the identity each habit votes for. Used by the weekly
 * review's identity multi-select and the /identity "Progress" tab.
 */

import { isDone } from "@/features/habits";
import { dateAdd } from "@/lib/helpers";
import type { Habit, Todo, WeeklyReview } from "@/lib/types";

/** One habit under an identity, with its all-time vote count. */
export interface IdentityHabit {
  habit: Habit;
  votes: number;
}

/** Votes cast in one rolling 7-day window (weekStartKey .. weekStartKey + 6). */
export interface WeeklyVotes {
  weekStartKey: string;
  votes: number;
}

/** Everything the Progress tab shows for one identity. */
export interface IdentityProgress {
  identity: string;
  habits: IdentityHabit[];
  totalVotes: number;
  /** Oldest week first, so it reads left-to-right as a trend. */
  weekly: WeeklyVotes[];
  /** Weekly reviews that selected this identity, newest first. */
  reviews: WeeklyReview[];
  /**
   * Completed todos linked to this identity. Shown beside the votes but kept
   * separate: todos never add to totalVotes.
   */
  todosDone: number;
}

/**
 * Done todos that are NOT loaded on the client, counted per identity by the
 * server. When "Load older" brings some of them in, the store subtracts them
 * here, so every done todo is counted exactly once: either as a loaded todo
 * or in these counts.
 */
export type OlderTodoCounts = Readonly<Record<string, number>>;

const NO_OLDER_TODOS: OlderTodoCounts = {};

/** Count of done check-ins in a habit's history, optionally within [from, to]. */
function countVotes(habit: Habit, from?: string, to?: string): number {
  return Object.keys(habit.history).filter(
    (key) => isDone(habit.history[key]) && (!from || key >= from) && (!to || key <= to),
  ).length;
}

/**
 * Identities the user can pick in the weekly review: every distinct habit
 * identity, plus any already-selected label whose habit has since been
 * removed, so editing an old review never silently drops a choice.
 */
export function identityOptions(habits: Habit[], selected: readonly string[] = []): string[] {
  const labels = new Set<string>();
  habits.forEach((habit) => {
    if (habit.identity.trim()) labels.add(habit.identity.trim());
  });
  selected.forEach((label) => labels.add(label));
  return Array.from(labels);
}

/**
 * Builds per-identity progress: the habits voting for it, all-time votes,
 * votes per rolling week for the last `weeks` weeks (ending `today`, matching
 * the weekly review's 7-day window), and the reviews that selected it.
 * Completed todos linked to an identity are counted as `todosDone`; an identity
 * that only appears on todos still gets a card. `older` adds the counts of
 * done todos that are not loaded, so the totals never shrink as days pass.
 * Identities are ordered by total votes, highest first.
 */
export function buildIdentityProgress(
  habits: Habit[],
  reviews: WeeklyReview[],
  today: string,
  weeks = 8,
  todos: readonly Todo[] = [],
  older: OlderTodoCounts = NO_OLDER_TODOS,
): IdentityProgress[] {
  const identities = new Set<string>(identityOptions(habits));
  reviews.forEach((review) => review.identities.forEach((label) => identities.add(label)));
  // Labels are trimmed the same way habit identities are, so ' a runner ' matches 'a runner'.
  const doneTodoLabels = todos
    .filter((todo) => todo.status === "done")
    .map((todo) => new Set(todo.identities.map((label) => label.trim()).filter(Boolean)));
  doneTodoLabels.forEach((labels) => labels.forEach((label) => identities.add(label)));
  Object.entries(older).forEach(([label, count]) => {
    if (count > 0) identities.add(label);
  });

  const weekStarts = Array.from({ length: weeks }, (_, index) => dateAdd(today, -7 * (weeks - index) + 1));

  return Array.from(identities)
    .map((identity) => {
      const linked = habits.filter((habit) => habit.identity.trim() === identity);
      const identityHabits = linked
        .map((habit) => ({ habit, votes: countVotes(habit) }))
        .sort((a, b) => b.votes - a.votes);
      return {
        identity,
        habits: identityHabits,
        totalVotes: identityHabits.reduce((sum, item) => sum + item.votes, 0),
        weekly: weekStarts.map((start) => ({
          weekStartKey: start,
          votes: linked.reduce((sum, habit) => sum + countVotes(habit, start, dateAdd(start, 6)), 0),
        })),
        reviews: reviews
          .filter((review) => review.identities.includes(identity))
          .sort((a, b) => b.weekStartKey.localeCompare(a.weekStartKey)),
        todosDone: doneTodoLabels.filter((labels) => labels.has(identity)).length + (older[identity] ?? 0),
      };
    })
    .sort((a, b) => b.totalVotes - a.totalVotes);
}
