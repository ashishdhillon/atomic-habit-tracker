import "server-only";

/**
 * Loads every todo a user has, including done todos of any age, for the data
 * backup. (The page snapshot only loads the last 30 days of done todos; a
 * backup should be a complete copy.)
 */

import { db as defaultDb } from "@/lib/db/client";
import { validateDatabaseUrl } from "@/lib/db/config";
import type { Todo } from "@/lib/types";

import { toTodo, todoInclude } from "./todo-records";

type DbClient = typeof defaultDb;

/** All of the user's todos, in manual position order. */
export async function listAllTodos(userId: string, db: DbClient = defaultDb): Promise<Todo[]> {
  validateDatabaseUrl();
  const records = await db.todo.findMany({
    where: { userId },
    include: todoInclude,
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  return records.map(toTodo);
}