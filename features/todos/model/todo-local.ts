/**
 * Local (optimistic) todo edits. The client store applies these instantly so
 * the screen updates before the server answers, then swaps in the server's
 * record. Pure functions: same input, same output, no React and no I/O.
 */

import type { Todo, TodoDraft, TodoMove, TodoPatch } from "@/lib/types";

/** Ids given to todos the server has not saved yet start with this prefix. */
export const TEMP_TODO_PREFIX = "temp-";

/** True while a newly created todo is still waiting for its real server id. */
export function isPendingTodo(todo: Pick<Todo, "id">): boolean {
  return todo.id.startsWith(TEMP_TODO_PREFIX);
}

/** The stand-in shown for a new todo while the server is saving it. */
export function todoFromDraft(draft: TodoDraft, id: string, nowIso: string, position: number): Todo {
  return {
    id,
    title: draft.title.trim(),
    notes: draft.notes?.trim() ?? "",
    status: draft.status ?? "todo",
    favorite: draft.favorite ?? false,
    dueDate: draft.dueDate ?? null,
    weekOf: draft.weekOf ?? null,
    estimateMinutes: draft.estimateMinutes ?? null,
    recurrence: draft.recurrence ?? null,
    completedOn: null,
    generatedFromId: null,
    habitIds: [...new Set(draft.habitIds ?? [])],
    identities: [...new Set(draft.identities ?? [])],
    position,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/** Apply an edit locally. Fields that were not sent stay as they were. */
export function applyTodoPatch(todo: Todo, patch: TodoPatch): Todo {
  const next: Todo = { ...todo };
  if (patch.title !== undefined) next.title = patch.title.trim();
  if (patch.notes !== undefined) next.notes = patch.notes.trim();
  if (patch.favorite !== undefined) next.favorite = patch.favorite;
  if (patch.dueDate !== undefined) next.dueDate = patch.dueDate;
  if (patch.weekOf !== undefined) next.weekOf = patch.weekOf;
  if (patch.estimateMinutes !== undefined) next.estimateMinutes = patch.estimateMinutes;
  if (patch.recurrence !== undefined) next.recurrence = patch.recurrence;
  if (patch.habitIds !== undefined) next.habitIds = [...new Set(patch.habitIds)];
  if (patch.identities !== undefined) next.identities = [...new Set(patch.identities)];
  return next;
}

/**
 * Apply a move locally. Moving into Done records `today` as the completion
 * day; moving out of Done clears it, exactly like the server does.
 */
export function applyTodoMove(todo: Todo, move: TodoMove, today: string): Todo {
  const next: Todo = { ...todo };
  if (move.position !== undefined) next.position = move.position;
  if (move.dueDate !== undefined) next.dueDate = move.dueDate;
  if (move.weekOf !== undefined) next.weekOf = move.weekOf;
  if (move.status !== undefined && move.status !== todo.status) {
    next.status = move.status;
    next.completedOn = move.status === "done" ? today : null;
  }
  return next;
}

/**
 * Fold a server answer into the list: replace the saved todo (matched by
 * `localId`, which may be a temporary id), add a newly generated recurring
 * occurrence, and drop an occurrence the server deleted on reopen.
 */
export function reconcileTodos(
  todos: readonly Todo[],
  localId: string,
  saved: Todo,
  extras: { next?: Todo | null; removedNextId?: string | null } = {},
): Todo[] {
  const replaced = todos.map((todo) => (todo.id === localId ? saved : todo));
  const removed = extras.removedNextId ? replaced.filter((todo) => todo.id !== extras.removedNextId) : replaced;
  const next = extras.next;
  if (!next || removed.some((todo) => todo.id === next.id)) return removed;
  return [...removed, next];
}

/** The fields of a todo that one change is allowed to write. */
export type TodoField = keyof Todo;

/** The fields an edit owns: exactly the ones it sends (never the position). */
export function patchFields(patch: TodoPatch): TodoField[] {
  return (Object.keys(patch) as (keyof TodoPatch)[]).filter((key) => patch[key] !== undefined);
}

/** The fields a move owns. A status change also owns the completion day. */
export function moveFields(move: TodoMove): TodoField[] {
  const fields: TodoField[] = [];
  if (move.status !== undefined) fields.push("status", "completedOn");
  if (move.position !== undefined) fields.push("position");
  if (move.dueDate !== undefined) fields.push("dueDate");
  if (move.weekOf !== undefined) fields.push("weekOf");
  return fields;
}

/**
 * Copy only `fields` from `source` onto `target`. Used when a server answer
 * arrives late: it may only overwrite what that change was about, so newer
 * changes to other fields (like a drag that saved a new order) survive.
 */
export function copyTodoFields(target: Todo, source: Todo, fields: readonly TodoField[]): Todo {
  const next: Todo = { ...target };
  for (const field of fields) (next as unknown as Record<string, unknown>)[field] = source[field];
  return next;
}

/** Put one todo back exactly as it was before an optimistic change (rollback). */
export function restoreTodo(todos: readonly Todo[], previous: Todo): Todo[] {
  return todos.map((todo) => (todo.id === previous.id ? previous : todo));
}

/** Re-insert a deleted todo at its old index (rollback of a delete). */
export function reinsertTodo(todos: readonly Todo[], previous: Todo, index: number): Todo[] {
  if (todos.some((todo) => todo.id === previous.id)) return [...todos];
  const copy = [...todos];
  copy.splice(Math.min(Math.max(index, 0), copy.length), 0, previous);
  return copy;
}

/** The next position at the end of a status column (new todos go to the bottom). */
export function nextPosition(todos: readonly Todo[], status: Todo["status"]): number {
  return todos.reduce((max, todo) => (todo.status === status ? Math.max(max, todo.position + 1) : max), 0);
}
