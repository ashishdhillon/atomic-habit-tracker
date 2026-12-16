import "server-only";

/**
 * Todo history — read-only queries for todos completed before the window the
 * store snapshot loads (see `DONE_HISTORY_DAYS`). The snapshot only carries
 * the last 30 days of done todos, so anything older is either summed up
 * (identity counts) or fetched a page at a time on request. Every query is
 * scoped to the user's id.
 */

import { db as defaultDb } from "@/lib/db/client";
import { validateDatabaseUrl } from "@/lib/db/config";
import { dateAdd } from "@/lib/helpers";
import { logger, redactUserId } from "@/lib/logger";
import type { Todo } from "@/lib/types";

import { readCounts } from "../model/done-retention";

import { toTodo, todoInclude } from "./todo-records";

type DbClient = typeof defaultDb;

const log = logger.child({ module: "repo.todos" });

/** How many days of completed todos the store snapshot loads. */
export const DONE_HISTORY_DAYS = 30;

/**
 * The first day whose completed todos the snapshot loads. Todos completed
 * before this day are "older history".
 */
export function doneHistoryStart(today: string): string {
  return dateAdd(today, -DONE_HISTORY_DAYS);
}

/**
 * For each identity label, how many done todos linked to it were completed
 * before the loaded window. Lets the identity page show all-time totals
 * without loading every old todo. A label listed twice on one todo counts once.
 * Todos already folded into monthly summaries (see todo-compaction) are
 * included through the summaries' identity counts.
 */
export async function countOlderDoneTodosByIdentity(
  userId: string,
  today: string,
  db: DbClient = defaultDb,
): Promise<Record<string, number>> {
  log.debug("Counting older done todos by identity", { event: "repo.todo.older_identity_counts", userId: redactUserId(userId) });
  validateDatabaseUrl();

  const [rows, summaries] = await Promise.all([
    db.todo.findMany({
      where: { userId, status: "done", completedOn: { lt: doneHistoryStart(today) } },
      select: { identities: true },
    }),
    db.todoDoneSummary.findMany({ where: { userId }, select: { identityCounts: true } }),
  ]);
  const counts: Record<string, number> = {};
  for (const summary of summaries) {
    for (const [label, count] of Object.entries(readCounts(summary.identityCounts))) {
      counts[label] = (counts[label] ?? 0) + count;
    }
  }
  for (const row of rows) {
    // Trim the same way habit identities are, so ' a runner ' matches 'a runner'.
    const labels = new Set(row.identities.map((label) => label.trim()).filter(Boolean));
    labels.forEach((label) => {
      counts[label] = (counts[label] ?? 0) + 1;
    });
  }
  return counts;
}

/** Whether the user has any done todo older than the loaded window (shows "Load older"). */
export async function hasOlderDoneTodos(userId: string, today: string, db: DbClient = defaultDb): Promise<boolean> {
  validateDatabaseUrl();
  const first = await db.todo.findFirst({
    where: { userId, status: "done", completedOn: { lt: doneHistoryStart(today) } },
    select: { id: true },
  });
  return first !== null;
}

/** Default and largest page size for "Load older" done todos. */
export const DONE_PAGE_DEFAULT = 30;
export const DONE_PAGE_MAX = 50;

/**
 * Where the next page starts. Pages are ordered newest day first, then by id,
 * so "after the todo `afterId` on day `before`" continues exactly where the
 * previous page stopped, even when many todos were done on the same day.
 */
export interface DonePageCursor {
  /** Only todos completed before this day (or on it, after `afterId`). */
  before: string;
  /** The id of the last todo already shown on the `before` day, if any. */
  afterId?: string;
  limit?: number;
}

export interface DonePage {
  todos: Todo[];
  /** True when there are still older done todos to fetch. */
  hasMore: boolean;
}

/** One page of the user's done todos, newest completion day first. */
export async function listDoneTodos(userId: string, cursor: DonePageCursor, db: DbClient = defaultDb): Promise<DonePage> {
  log.debug("Listing older done todos", { event: "repo.todo.list_done", userId: redactUserId(userId) });
  validateDatabaseUrl();
  const limit = Math.min(Math.max(cursor.limit ?? DONE_PAGE_DEFAULT, 1), DONE_PAGE_MAX);
  const position = cursor.afterId
    ? { OR: [{ completedOn: { lt: cursor.before } }, { completedOn: cursor.before, id: { gt: cursor.afterId } }] }
    : { completedOn: { lt: cursor.before } };

  // Ask for one extra row: if it comes back, there is at least one more page.
  const records = await db.todo.findMany({
    where: { userId, status: "done", ...position },
    include: todoInclude,
    orderBy: [{ completedOn: "desc" }, { id: "asc" }],
    take: limit + 1,
  });
  return { todos: records.slice(0, limit).map(toTodo), hasMore: records.length > limit };
}