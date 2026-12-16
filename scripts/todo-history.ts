/**
 * Done-todo history: measure it, and (only when asked) compact it.
 *
 *   npm run todos:history                    # read-only report (default)
 *   npm run todos:history -- compact --yes   # summarise + delete done todos older than 90 days
 *
 * Compaction works one user at a time in small batches, each in its own
 * locked transaction, so it is safe to stop and rerun. Run the report before
 * and after to confirm the Todo table really shrank. A human runs this after
 * the TodoDoneSummary migration is applied; it is never run on requests.
 */

import "dotenv/config";

import { compactDoneTodos } from "../features/todos/server/todo-compaction.repository";
import { doneRetentionCutoff } from "../features/todos/model/done-retention";
import { db } from "../lib/db/client";
import { todayKey } from "../lib/helpers";

const USERS_PER_PAGE = 100;

async function report(today: string): Promise<void> {
  const cutoff = doneRetentionCutoff(today);
  const [todos, done, awaiting, summaries, sizes] = await Promise.all([
    db.todo.count(),
    db.todo.count({ where: { status: "done" } }),
    db.todo.count({ where: { status: "done", completedOn: { lt: cutoff } } }),
    db.todoDoneSummary.count(),
    db.$queryRaw<{ todo: bigint; todo_habit: bigint; summary: bigint }[]>`
      SELECT pg_total_relation_size('"Todo"') AS todo,
             pg_total_relation_size('"TodoHabit"') AS todo_habit,
             pg_total_relation_size('"TodoDoneSummary"') AS summary`,
  ]);
  const size = sizes[0];
  console.table({
    "Todo rows": todos,
    "Done rows": done,
    [`Done rows before ${cutoff} (awaiting compaction)`]: awaiting,
    "Summary rows": summaries,
    "Todo table bytes": Number(size.todo),
    "TodoHabit table bytes": Number(size.todo_habit),
    "TodoDoneSummary table bytes": Number(size.summary),
  });
}

async function compactAll(today: string): Promise<void> {
  let cursor: string | undefined;
  let total = 0;
  for (;;) {
    const users = await db.user.findMany({
      select: { id: true },
      orderBy: { id: "asc" },
      take: USERS_PER_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (users.length === 0) break;
    for (const { id } of users) {
      const result = await compactDoneTodos(id, today);
      total += result.compacted;
    }
    cursor = users[users.length - 1].id;
  }
  console.log(`Compacted ${total} done todos.`);
}

async function main(): Promise<void> {
  const [command = "report", flag] = process.argv.slice(2);
  const today = todayKey();
  if (command === "report") return report(today);
  if (command === "compact" && flag === "--yes") {
    await report(today);
    await compactAll(today);
    return report(today);
  }
  console.error("Usage: todos:history [report] | compact --yes");
  process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
