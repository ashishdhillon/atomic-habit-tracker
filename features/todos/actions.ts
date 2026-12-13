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
  todoIdSchema,
  todoMoveSchema,
  todoOpenStatusSchema,
  todoUpdateSchema,
  type TodoCreateInput,
  type TodoMoveInput,
  type TodoUpdateInput,
} from "./contracts";
import {
  completeTodo,
  createTodo,
  deleteTodo,
  moveTodo,
  reopenTodo,
  updateTodo,
  type CompleteTodoResult,
  type CreateTodoResult,
  type DeleteTodoResult,
  type MoveTodoResult,
  type ReopenTodoResult,
  type UpdateTodoResult,
} from "./server";

const log = logger.child({ module: "actions.todos" });

const TODOS_PATH = "/todos";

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

export async function moveTodoAction(todoId: string, input: TodoMoveInput): Promise<MoveTodoResult> {
  const userId = await requireUserId();
  const id = todoIdSchema.parse(todoId);
  const data = todoMoveSchema.parse(input);
  log.info("Moving todo", { event: "todo.moved", userId: redactUserId(userId), todoId: id, status: data.status });
  // A move into Done records today as the completion day.
  const result = await moveTodo(userId, id, data, todayKey());
  revalidateOnSuccess(result);
  return result;
}

export async function completeTodoAction(todoId: string): Promise<CompleteTodoResult> {
  const userId = await requireUserId();
  const id = todoIdSchema.parse(todoId);
  log.info("Completing todo", { event: "todo.completed", userId: redactUserId(userId), todoId: id });
  const result = await completeTodo(userId, id, todayKey());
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
