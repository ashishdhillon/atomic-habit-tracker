import "server-only";

/**
 * Todo order — renumber the cards of one Board/Week column after a drag or a
 * "Move to..." so they show in exactly the order the user left them. Each id
 * gets its place in the list (0, 1, 2...) as its position. Only the signed-in
 * user's todos are touched: an id that is not theirs is quietly skipped.
 */

import { db as defaultDb } from "@/lib/db/client";
import { validateDatabaseUrl } from "@/lib/db/config";
import { logger, redactUserId } from "@/lib/logger";

import { todoReorderSchema } from "../contracts";
import type { ReorderTodosResult } from "./todo-results";

type DbClient = typeof defaultDb;

const log = logger.child({ module: "repo.todos" });

export async function reorderTodos(userId: string, ids: readonly string[], db: DbClient = defaultDb): Promise<ReorderTodosResult> {
  log.debug("Reordering todos", { event: "repo.todo.reorder", userId: redactUserId(userId), count: ids.length });
  validateDatabaseUrl();
  const orderedIds = todoReorderSchema.parse(ids);

  // All-or-nothing, so a failure never leaves a column half renumbered.
  const updated = await db.$transaction(async (tx) => {
    let count = 0;
    for (const [position, id] of orderedIds.entries()) {
      // `userId` in the filter means another user's todo matches nothing.
      const result = await tx.todo.updateMany({ where: { id, userId }, data: { position } });
      count += result.count;
    }
    return count;
  });
  return { ok: true, updated };
}