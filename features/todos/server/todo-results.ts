/**
 * Result types returned by the todo repositories (and passed through by the
 * server actions). Refusals are `{ ok: false, reason }` values rather than
 * thrown errors so the reason survives the trip to the browser.
 */

import type { Todo } from "@/lib/types";

import type { TodoCapReason } from "../model/todo-caps";

/** The 50-open or 10-recurring cap was reached (the spec's `TodoCapError`). */
export type TodoCapError = { ok: false; reason: TodoCapReason };
export type TodoNotFound = { ok: false; reason: "not_found" };
/** A habit link pointed at a habit the user does not own (or that is archived). */
export type TodoInvalidHabit = { ok: false; reason: "invalid_habit" };
/** A recurring todo would be left without a due date. */
export type TodoNeedsDueDate = { ok: false; reason: "recurrence_needs_due_date" };

export type CreateTodoResult = { ok: true; todo: Todo } | TodoCapError | TodoInvalidHabit | TodoNotFound;
export type UpdateTodoResult = { ok: true; todo: Todo } | TodoNotFound | TodoCapError | TodoInvalidHabit | TodoNeedsDueDate;
export type DeleteTodoResult = { ok: true; id: string } | TodoNotFound;

/** `next` is the open occurrence that follows a completed recurring todo (null otherwise). */
export type CompleteTodoResult = { ok: true; todo: Todo; next: Todo | null } | TodoNotFound;
/** `removedNextId` is the generated occurrence deleted by the reopen, if any. */
export type ReopenTodoResult = { ok: true; todo: Todo; removedNextId: string | null } | TodoNotFound | TodoCapError;
export type MoveTodoResult =
  | { ok: true; todo: Todo; next: Todo | null; removedNextId: string | null }
  | TodoNotFound
  | TodoCapError
  | TodoNeedsDueDate;

/** A column renumbering; `updated` is how many of the ids were the user's todos. */
export type ReorderTodosResult = { ok: true; updated: number };