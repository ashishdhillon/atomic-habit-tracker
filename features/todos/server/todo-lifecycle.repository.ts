import "server-only";

/**
 * Todo lifecycle — completing, reopening and moving todos.
 *
 * Recurring todos are stored one row per occurrence. Completing an occurrence
 * marks it done and, in the same transaction, inserts the next occurrence
 * (pointing back via `generatedFromId`). Reopening undoes that: the generated
 * occurrence is removed while it is still open, so a series never has two
 * open rows. Every query is scoped to the user's id.
 */

import { db as defaultDb } from "@/lib/db/client";
import { validateDatabaseUrl } from "@/lib/db/config";
import { logger, redactUserId } from "@/lib/logger";
import type { Todo } from "@/lib/types";

import { todoMoveSchema, type TodoMoveInput } from "../contracts";
import { isValidDayKey, mondayOf } from "../model/day-keys";
import { nextDueDate } from "../model/recurrence";
import { capReason } from "../model/todo-caps";
import {
  findOwnedTodo,
  loadOpenCounts,
  lockUserTodos,
  parseRecurrence,
  recurrenceData,
  toTodo,
  todoInclude,
  type TodoRecord,
  type Tx,
} from "./todo-records";
import type { CompleteTodoResult, MoveTodoResult, ReopenTodoResult } from "./todo-results";

type DbClient = typeof defaultDb;

const log = logger.child({ module: "repo.todos" });

/** Fields a move may change alongside the status. */
type MoveFields = { position?: number; dueDate?: string | null; weekOf?: string | null };

function assertDayKey(dateKey: string) {
  if (!isValidDayKey(dateKey)) throw new RangeError(`Invalid completion date "${dateKey}".`);
}

async function completeInTx(tx: Tx, userId: string, existing: TodoRecord, dateKey: string, fields: MoveFields = {}) {
  // Already done: keep it as it is (apart from any position/date move) so a double
  // click never re-dates the completion or creates a second successor.
  const wasDone = existing.status === "done";
  const record = wasDone
    ? Object.keys(fields).length
      ? await tx.todo.update({ where: { id: existing.id, userId }, data: fields, include: todoInclude })
      : existing
    : await tx.todo.update({
        where: { id: existing.id, userId },
        data: { ...fields, status: "done", completedOn: dateKey },
        include: todoInclude,
      });

  const recurrence = parseRecurrence(record.recurrence);
  if (!recurrence) return { ok: true as const, todo: toTodo(record), next: null };

  // Only one successor per occurrence: reuse it if it already exists.
  const existingNext = await tx.todo.findFirst({ where: { generatedFromId: record.id, userId }, include: todoInclude });
  if (existingNext) return { ok: true as const, todo: toTodo(record), next: toTodo(existingNext) };

  // A todo that was already done only gets a next occurrence when it is
  // actually completed (open -> done). If the user deleted that occurrence
  // later, moving the done card around must not bring it back (or push the
  // user past the caps).
  if (wasDone) return { ok: true as const, todo: toTodo(record), next: null };

  // A "specific days" series ends after its last picked day: no successor.
  const dueDate = nextDueDate(recurrence, record.dueDate ?? dateKey);
  if (dueDate === null) return { ok: true as const, todo: toTodo(record), next: null };
  const next = await tx.todo.create({
    data: {
      userId,
      title: record.title,
      notes: record.notes,
      status: "todo",
      favorite: record.favorite,
      dueDate,
      // Keep a week allocation in step with the new due date.
      weekOf: record.weekOf ? mondayOf(dueDate) : null,
      estimateMinutes: record.estimateMinutes,
      recurrence: recurrenceData(recurrence),
      identities: record.identities,
      position: record.position,
      generatedFromId: record.id,
      habits: { create: record.habits.map((link) => ({ habitId: link.habitId })) },
    },
    include: todoInclude,
  });
  return { ok: true as const, todo: toTodo(record), next: toTodo(next) };
}

async function reopenInTx(
  tx: Tx,
  userId: string,
  existing: TodoRecord,
  status: "todo" | "doing",
  fields: MoveFields = {},
): Promise<ReopenTodoResult> {
  if (existing.status !== "done") {
    const record = await tx.todo.update({ where: { id: existing.id, userId }, data: { ...fields, status }, include: todoInclude });
    return { ok: true, todo: toTodo(record), removedNextId: null };
  }

  // The generated next occurrence is removed only while it is still open;
  // a successor the user already completed is history and stays.
  const successor = await tx.todo.findFirst({ where: { generatedFromId: existing.id, userId } });
  const removable = successor && successor.status !== "done" ? successor : null;

  // Removing the open successor frees the slot this todo is about to take back.
  const counts = await loadOpenCounts(tx, userId);
  if (removable) {
    counts.open -= 1;
    if (parseRecurrence(removable.recurrence)) counts.recurring -= 1;
  }
  const reason = capReason(counts, { open: true, recurring: parseRecurrence(existing.recurrence) !== null });
  if (reason) {
    log.info("Todo reopen refused: cap reached", { event: "repo.todo.reopen.capped", userId: redactUserId(userId), reason });
    return { ok: false, reason };
  }

  if (removable) await tx.todo.deleteMany({ where: { id: removable.id, userId } });
  const record = await tx.todo.update({
    where: { id: existing.id, userId },
    data: { ...fields, status, completedOn: null },
    include: todoInclude,
  });
  return { ok: true, todo: toTodo(record), removedNextId: removable?.id ?? null };
}

/** Mark a todo done on `dateKey`; a recurring todo also gets its next occurrence. */
export async function completeTodo(userId: string, todoId: string, dateKey: string, db: DbClient = defaultDb): Promise<CompleteTodoResult> {
  log.debug("Completing todo", { event: "repo.todo.complete", userId: redactUserId(userId), todoId });
  validateDatabaseUrl();
  assertDayKey(dateKey);

  return db.$transaction(async (tx): Promise<CompleteTodoResult> => {
    // Same per-user lock as moves and reopens: otherwise a tick and a Board
    // drag of the same todo arriving together could both read it as open
    // (or reopen it while it is being completed) and leave the series with
    // two open occurrences.
    await lockUserTodos(tx, userId);
    const existing = await findOwnedTodo(tx, userId, todoId);
    if (!existing) return { ok: false, reason: "not_found" };
    return completeInTx(tx, userId, existing, dateKey);
  });
}

/** Move a done todo back to "todo" (or "doing"), subject to the open caps. */
export async function reopenTodo(
  userId: string,
  todoId: string,
  status: "todo" | "doing" = "todo",
  db: DbClient = defaultDb,
): Promise<ReopenTodoResult> {
  log.debug("Reopening todo", { event: "repo.todo.reopen", userId: redactUserId(userId), todoId });
  validateDatabaseUrl();

  return db.$transaction(async (tx): Promise<ReopenTodoResult> => {
    await lockUserTodos(tx, userId);
    const existing = await findOwnedTodo(tx, userId, todoId);
    if (!existing) return { ok: false, reason: "not_found" };
    return reopenInTx(tx, userId, existing, status);
  });
}

/**
 * A Board/Week/"Move to..." move: any of status, position, due date and week.
 * A move into Done goes through the completion rules and a move out of Done
 * through the reopen rules, so recurrence and caps behave the same either way.
 */
export async function moveTodo(
  userId: string,
  todoId: string,
  input: TodoMoveInput,
  dateKey: string,
  db: DbClient = defaultDb,
): Promise<MoveTodoResult> {
  log.debug("Moving todo", { event: "repo.todo.move", userId: redactUserId(userId), todoId });
  validateDatabaseUrl();
  assertDayKey(dateKey);
  const { status, ...rest } = todoMoveSchema.parse(input);
  const fields: MoveFields = Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined));

  return db.$transaction(async (tx): Promise<MoveTodoResult> => {
    // A move out of Done counts against the open caps.
    await lockUserTodos(tx, userId);
    const existing = await findOwnedTodo(tx, userId, todoId);
    if (!existing) return { ok: false, reason: "not_found" };

    const dueDate = fields.dueDate !== undefined ? fields.dueDate : existing.dueDate;
    if (parseRecurrence(existing.recurrence) && !dueDate) return { ok: false, reason: "recurrence_needs_due_date" };

    const target = status ?? (existing.status as Todo["status"]);
    if (target === "done") {
      const result = await completeInTx(tx, userId, existing, dateKey, fields);
      return { ...result, removedNextId: null };
    }
    const result = await reopenInTx(tx, userId, existing, target, fields);
    return result.ok ? { ...result, next: null } : result;
  });
}
