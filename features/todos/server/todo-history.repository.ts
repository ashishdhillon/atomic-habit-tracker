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
 */
export async function countOlderDoneTodosByIdentity(
  userId: string,
  today: string,
  db: DbClient = defaultDb,
): Promise<Record<string, number>> {
  log.debug("Counting older done todos by identity", { event: "repo.todo.older_identity_counts", userId: redactUserId(userId) });
  validateDatabaseUrl();

  const rows = await db.todo.findMany({
    where: { userId, status: "done", completedOn: { lt: doneHistoryStart(today) } },
    select: { identities: true },
  });
  const counts: Record<string, number> = {};
  for (const row of rows) {
    // Trim the same way habit identities are, so ' a runner ' matches 'a runner'.
    const labels = new Set(row.identities.map((label) => label.trim()).filter(Boolean));
    labels.forEach((label) => {
      counts[label] = (counts[label] ?? 0) + 1;
    });
  }
  return counts;
}
