/**
 * Done-todo retention — which completed todos keep their full detail row and
 * how older ones are folded into monthly summaries.
 *
 * Detail rows are kept for the last `DONE_RETENTION_DAYS` days. A todo
 * completed before that cutoff is condensed into one summary per user, month
 * and series (a recurring todo's title, or a single "one-off" bucket), which
 * keeps a count plus counts per identity and per linked habit. That keeps the
 * identity page's all-time totals right while the Todo table stays bounded.
 *
 * Pure: no React, Prisma or I/O.
 */

import { dateAdd } from "@/lib/helpers";

/** How many days of done todos keep their full detail. */
export const DONE_RETENTION_DAYS = 90;

/** The bucket every non-recurring done todo of a month is folded into. */
export const ONE_OFF_SERIES = "one-off";

/**
 * The first day whose done todos are kept in full. A todo completed exactly on
 * this day is kept; one completed the day before may be summarised.
 */
export function doneRetentionCutoff(today: string): string {
  return dateAdd(today, -DONE_RETENTION_DAYS);
}

/** The minimum a done row needs to be summarised. */
export interface CompactableTodo {
  title: string;
  recurrence: unknown;
  completedOn: string | null;
  identities: string[];
  habits: { habitId: string }[];
}

/** One summary bucket: what gets added to (or creates) a `TodoDoneSummary` row. */
export interface DoneSummaryDelta {
  month: string;
  seriesKey: string;
  title: string | null;
  count: number;
  identityCounts: Record<string, number>;
  habitCounts: Record<string, number>;
}

/** Which summary a done todo belongs to. Recurring todos group by trimmed title. */
export function summaryKey(todo: Pick<CompactableTodo, "title" | "recurrence" | "completedOn">): {
  month: string;
  seriesKey: string;
  title: string | null;
} {
  const month = (todo.completedOn ?? "").slice(0, 7);
  if (!todo.recurrence) return { month, seriesKey: ONE_OFF_SERIES, title: null };
  const title = todo.title.trim();
  return { month, seriesKey: `repeat:${title}`, title };
}

/** Add `extra` counts into `base` (returns a new object). */
export function addCounts(base: Record<string, number>, extra: Record<string, number>): Record<string, number> {
  const next = { ...base };
  for (const [key, value] of Object.entries(extra)) next[key] = (next[key] ?? 0) + value;
  return next;
}

/**
 * Group done todos into summary deltas. Identity labels are trimmed and counted
 * once per todo, the same way `countOlderDoneTodosByIdentity` counts them.
 */
export function summariseDoneTodos(todos: readonly CompactableTodo[]): DoneSummaryDelta[] {
  const buckets = new Map<string, DoneSummaryDelta>();
  for (const todo of todos) {
    const key = summaryKey(todo);
    const id = `${key.month}|${key.seriesKey}`;
    const bucket = buckets.get(id) ?? { ...key, count: 0, identityCounts: {}, habitCounts: {} };
    bucket.count += 1;
    new Set(todo.identities.map((label) => label.trim()).filter(Boolean)).forEach((label) => {
      bucket.identityCounts[label] = (bucket.identityCounts[label] ?? 0) + 1;
    });
    new Set(todo.habits.map((link) => link.habitId)).forEach((habitId) => {
      bucket.habitCounts[habitId] = (bucket.habitCounts[habitId] ?? 0) + 1;
    });
    buckets.set(id, bucket);
  }
  return [...buckets.values()];
}

/** Read a stored JSON counts column defensively (anything malformed counts as empty). */
export function readCounts(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const counts: Record<string, number> = {};
  for (const [key, count] of Object.entries(value)) {
    if (typeof count === "number" && Number.isFinite(count) && count > 0) counts[key] = count;
  }
  return counts;
}
