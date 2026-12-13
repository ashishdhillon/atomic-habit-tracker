"use server";

/**
 * Todo server actions: the browser calls these to create, edit, move,
 * complete, reopen and delete todos. Each one checks who is signed in,
 * validates the input with the Zod contracts (an invalid payload throws a
 * ZodError before anything is written), logs the event, writes through the
 * todos repositories and refreshes the cached /todos page.
 *
 * Refusals such as a full cap come back as `{ ok: false, reason }` results,
 * unchanged from the repository, so the UI can show the right message.
 */

import { revalidatePath } from "next/cache";

import { requireUserId } from "@/lib/auth/session";
import { todayKey } from "@/lib/helpers";
import { logger, redactUserId } from "@/lib/logger";

import {
  todoCreateSchema,
  todoDonePageSchema,
  todoIdSchema,
  todoMoveSchema,
  todoOpenStatusSchema,
  todoReorderSchema,
  todoUpdateSchema,
  type TodoCreateInput,
  type TodoDonePageInput,
  type TodoMoveInput,
  type TodoUpdateInput,
} from "./contracts";
import { trustedClientDay } from "./model/day-keys";
import {
  completeTodo,
  createTodo,
  deleteTodo,
  doneHistoryStart,
  listDoneTodos,
  moveTodo,
  reopenTodo,
  reorderTodos,
  updateTodo,
  type CompleteTodoResult,
  type CreateTodoResult,
  type DeleteTodoResult,
  type DonePage,
  type MoveTodoResult,
  type ReopenTodoResult,
  type ReorderTodosResult,
  type UpdateTodoResult,
} from "./server";

const log = logger.child({ module: "actions.todos" });

const TODOS_PATH = "/todos";

/**
 * The day a completion is recorded on: the browser's own "today" when it is
 * believable (within a day of the server's UTC date), else the server's day.
 */
function completionDay(clientDateKey: unknown): string {
  const serverUtcToday = new Date().toISOString().slice(0, 10);
  return trustedClientDay(clientDateKey, serverUtcToday) ?? todayKey();
}

/** Refresh cached pages only when something was actually written. */
function revalidateOnSuccess(result: { ok: boolean }) {
  if (result.ok) revalidatePath(TODOS_PATH);
}

export async function createTodoAction(input: TodoCreateInput): Promise<CreateTodoResult> {
  const userId = await requireUserId();
  const data = todoCreateSchema.parse(input);
  log.info("Creating todo", { event: "todo.created", userId: redactUserId(userId), recurring: data.recurrence !== null });
  const result = await createTodo(userId, data);
  revalidateOnSuccess(result);
  return result;
}

export async function updateTodoAction(todoId: string, patch: TodoUpdateInput): Promise<UpdateTodoResult> {
  const userId = await requireUserId();
  const id = todoIdSchema.parse(todoId);
  const data = todoUpdateSchema.parse(patch);
  log.info("Updating todo", { event: "todo.updated", userId: redactUserId(userId), todoId: id });
  const result = await updateTodo(userId, id, data);
  revalidateOnSuccess(result);
  return result;
}

/** `dateKey` is the browser's today (YYYY-MM-DD), used if a move completes the todo. */
export async function moveTodoAction(todoId: string, input: TodoMoveInput, dateKey?: string): Promise<MoveTodoResult> {
  const userId = await requireUserId();
  const id = todoIdSchema.parse(todoId);
  const data = todoMoveSchema.parse(input);
  log.info("Moving todo", { event: "todo.moved", userId: redactUserId(userId), todoId: id, status: data.status });
  // A move into Done records today (the user's day) as the completion day.
  const result = await moveTodo(userId, id, data, completionDay(dateKey));
  revalidateOnSuccess(result);
  return result;
}

/** `dateKey` is the browser's today (YYYY-MM-DD), so the todo is done on the user's day. */
export async function completeTodoAction(todoId: string, dateKey?: string): Promise<CompleteTodoResult> {
  const userId = await requireUserId();
  const id = todoIdSchema.parse(todoId);
  log.info("Completing todo", { event: "todo.completed", userId: redactUserId(userId), todoId: id });
  const result = await completeTodo(userId, id, completionDay(dateKey));
  revalidateOnSuccess(result);
  return result;
}

/**
 * Save a Board/Week column's new card order after a drag or "Move to...":
 * each id's place in the list becomes its position. Ids that are not the
 * user's are ignored.
 */
export async function reorderTodosAction(ids: string[]): Promise<ReorderTodosResult> {
  const userId = await requireUserId();
  const orderedIds = todoReorderSchema.parse(ids);
  log.info("Reordering todos", { event: "todo.reordered", userId: redactUserId(userId), count: orderedIds.length });
  const result = await reorderTodos(userId, orderedIds);
  revalidateOnSuccess(result);
  return result;
}

export async function reopenTodoAction(todoId: string, status: "todo" | "doing" = "todo"): Promise<ReopenTodoResult> {
  const userId = await requireUserId();
  const id = todoIdSchema.parse(todoId);
  const nextStatus = todoOpenStatusSchema.parse(status);
  log.info("Reopening todo", { event: "todo.reopened", userId: redactUserId(userId), todoId: id });
  const result = await reopenTodo(userId, id, nextStatus);
  revalidateOnSuccess(result);
  return result;
}

export async function deleteTodoAction(todoId: string): Promise<DeleteTodoResult> {
  const userId = await requireUserId();
  const id = todoIdSchema.parse(todoId);
  log.info("Deleting todo", { event: "todo.deleted", userId: redactUserId(userId), todoId: id });
  const result = await deleteTodo(userId, id);
  revalidateOnSuccess(result);
  return result;
}

/**
 * One page of the user's older done todos for the "Load older" button.
 * Without a cursor it starts just before the 30 days the page already loaded.
 * Read-only, so nothing is revalidated.
 */
export async function listDoneTodosAction(input: TodoDonePageInput = {}): Promise<DonePage> {
  const userId = await requireUserId();
  const data = todoDonePageSchema.parse(input);
  log.info("Loading older done todos", { event: "todo.listed_done", userId: redactUserId(userId) });
  return listDoneTodos(userId, {
    before: data.before ?? doneHistoryStart(todayKey()),
    afterId: data.afterId,
    limit: data.limit,
  });
}