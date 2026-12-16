import "server-only";

/**
 * Todos repository — list, create, edit and delete a user's todos. Every query
 * is scoped to the signed-in user's id, so another user's todo is always
 * "not found". Completing, reopening and moving live in
 * `todo-lifecycle.repository.ts`.
 *
 * Business refusals (a cap, a bad habit link) come back as `{ ok: false,
 * reason }` instead of being thrown: Next.js strips thrown error messages from
 * server actions in production, so a reason code is the only reliable way to
 * tell the browser *why* a write was refused.
 */

import { db as defaultDb } from "@/lib/db/client";
import { validateDatabaseUrl } from "@/lib/db/config";
import { logger, redactUserId } from "@/lib/logger";
import type { Todo } from "@/lib/types";

import { todoCreateSchema, todoUpdateSchema, type TodoCreateInput, type TodoUpdateInput } from "../contracts";
import { capReason, isOpenStatus } from "../model/todo-caps";
import {
  findOwnedTodo,
  loadOpenCounts,
  lockUserTodos,
  ownsAllHabits,
  parseRecurrence,
  recurrenceData,
  toTodo,
  todoInclude,
} from "./todo-records";
import { doneHistoryStart } from "./todo-history.repository";
import type { CreateTodoResult, DeleteTodoResult, UpdateTodoResult } from "./todo-results";

type DbClient = typeof defaultDb;

const log = logger.child({ module: "repo.todos" });

/**
 * The user's open todos plus todos completed in the last `DONE_HISTORY_DAYS`
 * days (counted back from `today`), in manual position order.
 */
export async function listTodos(userId: string, today: string, db: DbClient = defaultDb): Promise<Todo[]> {
  log.debug("Listing todos", { event: "repo.todo.list", userId: redactUserId(userId) });
  validateDatabaseUrl();
  // How many days of completed todos the store snapshot loads lives with the history queries.
  const doneSince = doneHistoryStart(today);

  const records = await db.todo.findMany({
    where: {
      userId,
      OR: [{ status: { not: "done" } }, { status: "done", completedOn: { gte: doneSince } }],
    },
    include: todoInclude,
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  return records.map(toTodo);
}

export async function createTodo(userId: string, input: TodoCreateInput, db: DbClient = defaultDb): Promise<CreateTodoResult> {
  log.debug("Creating todo", { event: "repo.todo.create", userId: redactUserId(userId) });
  validateDatabaseUrl();
  const data = todoCreateSchema.parse(input);
  const recurring = data.recurrence !== null;

  // Count and insert in one transaction so two quick creates can't both slip under the cap.
  return db.$transaction(async (tx): Promise<CreateTodoResult> => {
    await lockUserTodos(tx, userId);
    // A retry of a create that already saved: hand back that todo, never a second one.
    // Checked before the caps, so the retry isn't refused by the todo it created.
    if (data.requestId) {
      const prior = await tx.todo.findFirst({ where: { id: data.requestId }, include: todoInclude });
      if (prior && prior.userId === userId) {
        log.info("Todo create repeated: returning the saved todo", { event: "repo.todo.create.repeat", userId: redactUserId(userId) });
        return { ok: true, todo: toTodo(prior) };
      }
      // Another account's id: fail like any unexpected error, so the answer doesn't reveal that the id exists.
      if (prior) {
        log.warn("Todo create request id is taken", { event: "repo.todo.create.id_taken", userId: redactUserId(userId) });
        throw new Error("Couldn't save the todo.");
      }
    }
    const counts = await loadOpenCounts(tx, userId);
    const reason = capReason(counts, { open: true, recurring });
    if (reason) {
      log.info("Todo create refused: cap reached", { event: "repo.todo.create.capped", userId: redactUserId(userId), reason });
      return { ok: false, reason };
    }
    if (!(await ownsAllHabits(tx, userId, data.habitIds))) {
      return { ok: false, reason: "invalid_habit" };
    }

    const record = await tx.todo.create({
      data: {
        ...(data.requestId ? { id: data.requestId } : {}),
        userId,
        title: data.title,
        notes: data.notes,
        status: data.status,
        favorite: data.favorite,
        dueDate: data.dueDate,
        weekOf: data.weekOf,
        estimateMinutes: data.estimateMinutes,
        recurrence: recurrenceData(data.recurrence),
        identities: data.identities,
        // New todos go to the end of the open list.
        position: counts.maxPosition + 1,
        habits: { create: data.habitIds.map((habitId) => ({ habitId })) },
      },
      include: todoInclude,
    });
    return { ok: true, todo: toTodo(record) };
  });
}

/** Edit a todo's details. Status changes go through `moveTodo`/`completeTodo`/`reopenTodo`. */
export async function updateTodo(
  userId: string,
  todoId: string,
  patch: TodoUpdateInput,
  db: DbClient = defaultDb,
): Promise<UpdateTodoResult> {
  log.debug("Updating todo", { event: "repo.todo.update", userId: redactUserId(userId), todoId });
  validateDatabaseUrl();
  const data = todoUpdateSchema.parse(patch);

  return db.$transaction(async (tx): Promise<UpdateTodoResult> => {
    // An edit can make a todo recurring, which takes a recurring slot.
    await lockUserTodos(tx, userId);
    const existing = await findOwnedTodo(tx, userId, todoId);
    if (!existing) return { ok: false, reason: "not_found" };

    // Check the rules against the todo as it will look after the edit.
    const wasRecurring = parseRecurrence(existing.recurrence) !== null;
    const nextRecurrence = data.recurrence !== undefined ? data.recurrence : parseRecurrence(existing.recurrence);
    const nextDueDate = data.dueDate !== undefined ? data.dueDate : existing.dueDate;
    if (nextRecurrence && !nextDueDate) return { ok: false, reason: "recurrence_needs_due_date" };

    // An open todo that starts recurring takes one of the 10 recurring slots.
    if (isOpenStatus(existing.status) && !wasRecurring && nextRecurrence) {
      const reason = capReason(await loadOpenCounts(tx, userId), { open: false, recurring: true });
      if (reason) return { ok: false, reason };
    }
    // Only check habits being newly linked. A link made earlier may point at a
    // habit that has since been archived; it can stay (or be removed) without
    // blocking every other edit to the todo.
    if (data.habitIds) {
      const alreadyLinked = new Set(existing.habits.map((link) => link.habitId));
      const added = data.habitIds.filter((habitId) => !alreadyLinked.has(habitId));
      if (!(await ownsAllHabits(tx, userId, added))) return { ok: false, reason: "invalid_habit" };
    }

    const record = await tx.todo.update({
      where: { id: existing.id, userId },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.favorite !== undefined ? { favorite: data.favorite } : {}),
        ...(data.dueDate !== undefined ? { dueDate: data.dueDate } : {}),
        ...(data.weekOf !== undefined ? { weekOf: data.weekOf } : {}),
        ...(data.estimateMinutes !== undefined ? { estimateMinutes: data.estimateMinutes } : {}),
        ...(data.recurrence !== undefined ? { recurrence: recurrenceData(data.recurrence) } : {}),
        ...(data.identities !== undefined ? { identities: data.identities } : {}),
        // Replace the habit links wholesale when a new list is sent.
        ...(data.habitIds !== undefined
          ? { habits: { deleteMany: {}, create: data.habitIds.map((habitId) => ({ habitId })) } }
          : {}),
      },
      include: todoInclude,
    });
    return { ok: true, todo: toTodo(record) };
  });
}

export async function deleteTodo(userId: string, todoId: string, db: DbClient = defaultDb): Promise<DeleteTodoResult> {
  log.debug("Deleting todo", { event: "repo.todo.delete", userId: redactUserId(userId), todoId });
  validateDatabaseUrl();

  // `deleteMany` with the user id in the filter deletes nothing for someone else's todo.
  const { count } = await db.todo.deleteMany({ where: { id: todoId, userId } });
  return count > 0 ? { ok: true, id: todoId } : { ok: false, reason: "not_found" };
}
