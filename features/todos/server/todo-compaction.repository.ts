import "server-only";

/**
 * Todo compaction — keeps the Todo table bounded. Done todos completed before
 * the retention cutoff (`doneRetentionCutoff`, 90 days) are folded into
 * `TodoDoneSummary` rows (one per user, month and series) and their detail
 * rows are deleted.
 *
 * Safety rules:
 * - Only `status = "done"` rows before the cutoff are touched. Open todos,
 *   including the next occurrence of a recurring series, are never read or
 *   changed; their `generatedFromId` simply points at a row that is gone.
 * - Everything is scoped to one user id.
 * - Work happens in small batches. Each batch takes the same per-user lock as
 *   completing and reopening, then adds its counts to the summaries and
 *   deletes its rows in ONE transaction. A crash leaves either both or
 *   neither, so rerunning is always safe and never counts a todo twice.
 *
 * Run it from `scripts/todo-history.ts`, never from a request.
 */

import { db as defaultDb } from "@/lib/db/client";
import { validateDatabaseUrl } from "@/lib/db/config";
import { logger, redactUserId } from "@/lib/logger";
import type { DoneMonthSummary } from "@/lib/types";

import { addCounts, doneRetentionCutoff, readCounts, summariseDoneTodos } from "../model/done-retention";
import { lockUserTodos } from "./todo-records";

type DbClient = typeof defaultDb;

const log = logger.child({ module: "repo.todos.compaction" });

/** Default number of done todos summarised per transaction. */
export const COMPACTION_BATCH_SIZE = 500;

export interface CompactionOptions {
  batchSize?: number;
  /** Stop after this many batches (the next run carries on). */
  maxBatches?: number;
}

export interface CompactionResult {
  /** Done todos summarised and deleted. */
  compacted: number;
  batches: number;
  /** True when no eligible row is left for this user. */
  finished: boolean;
}

/** The rows a batch reads: only what the summaries need. */
const compactSelect = {
  id: true,
  title: true,
  recurrence: true,
  completedOn: true,
  identities: true,
  habits: { select: { habitId: true } },
} as const;

/** Summarise and delete one batch. Returns how many todos it removed. */
async function compactBatch(db: DbClient, userId: string, cutoff: string, batchSize: number): Promise<number> {
  return db.$transaction(async (tx) => {
    await lockUserTodos(tx, userId);
    const rows = await tx.todo.findMany({
      where: { userId, status: "done", completedOn: { lt: cutoff } },
      select: compactSelect,
      orderBy: [{ completedOn: "asc" }, { id: "asc" }],
      take: batchSize,
    });
    if (rows.length === 0) return 0;

    for (const delta of summariseDoneTodos(rows)) {
      const where = { userId_month_seriesKey: { userId, month: delta.month, seriesKey: delta.seriesKey } };
      const existing = await tx.todoDoneSummary.findUnique({ where });
      await tx.todoDoneSummary.upsert({
        where,
        create: { userId, ...delta },
        update: {
          count: (existing?.count ?? 0) + delta.count,
          identityCounts: addCounts(readCounts(existing?.identityCounts), delta.identityCounts),
          habitCounts: addCounts(readCounts(existing?.habitCounts), delta.habitCounts),
        },
      });
    }

    // Repeat the filters: under the lock nothing can have changed, but a row
    // that is somehow no longer done must never be deleted.
    const { count } = await tx.todo.deleteMany({
      where: { userId, status: "done", completedOn: { lt: cutoff }, id: { in: rows.map((row) => row.id) } },
    });
    if (count !== rows.length) throw new Error("Todo compaction batch changed underneath the lock");
    return count;
  });
}

/** Summarise all of one user's done todos older than the retention window. */
export async function compactDoneTodos(
  userId: string,
  today: string,
  options: CompactionOptions = {},
  db: DbClient = defaultDb,
): Promise<CompactionResult> {
  validateDatabaseUrl();
  const cutoff = doneRetentionCutoff(today);
  const batchSize = Math.max(1, options.batchSize ?? COMPACTION_BATCH_SIZE);
  const maxBatches = options.maxBatches ?? Number.POSITIVE_INFINITY;
  let compacted = 0;
  let batches = 0;

  while (batches < maxBatches) {
    const removed = await compactBatch(db, userId, cutoff, batchSize);
    if (removed === 0) break;
    compacted += removed;
    batches += 1;
    if (removed < batchSize) break;
  }

  const finished = !(await hasTodosAwaitingCompaction(userId, today, db));
  log.info("Todo history compacted", {
    event: "repo.todo.compact",
    userId: redactUserId(userId),
    compacted,
    batches,
    finished,
  });
  return { compacted, batches, finished };
}

/**
 * Whether the user still has done todos old enough to be summarised. The Done
 * list shows a notice (with a link to the backup) while this is true.
 */
export async function hasTodosAwaitingCompaction(userId: string, today: string, db: DbClient = defaultDb): Promise<boolean> {
  validateDatabaseUrl();
  const row = await db.todo.findFirst({
    where: { userId, status: "done", completedOn: { lt: doneRetentionCutoff(today) } },
    select: { id: true },
  });
  return row !== null;
}

/** Summarised done todos per month, newest month first. */
export async function listDoneMonthSummaries(userId: string, db: DbClient = defaultDb): Promise<DoneMonthSummary[]> {
  validateDatabaseUrl();
  const rows = await db.todoDoneSummary.findMany({ where: { userId }, select: { month: true, count: true } });
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.month, (totals.get(row.month) ?? 0) + row.count);
  return [...totals.entries()]
    .map(([month, count]) => ({ month, count }))
    .filter((summary) => summary.count > 0)
    .sort((a, b) => (a.month < b.month ? 1 : -1));
}
