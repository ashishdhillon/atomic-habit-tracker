/**
 * Todo caps. The server is the authority (it re-counts inside the write
 * transaction); the client uses the same helpers to disable "Add" early.
 *
 * - At most 50 open (not done) todos per user.
 * - At most 10 of those open todos may be recurring. Recurring todos also
 *   count toward the 50.
 */

import type { TodoRecurrence, TodoStatus } from "@/lib/types";

export const MAX_OPEN_TODOS = 50;
export const MAX_OPEN_RECURRING = 10;

/** Why a write was refused: the 50-open cap or the 10-recurring cap. */
export type TodoCapReason = "open_cap" | "recurring_cap";

export interface OpenTodoCounts {
  open: number;
  recurring: number;
}

type CountableTodo = { status: TodoStatus | string; recurrence: TodoRecurrence | null | unknown };

/** An open todo is any todo that is not done (to do or doing). */
export function isOpenStatus(status: TodoStatus | string): boolean {
  return status !== "done";
}

/** Count open todos and how many of them are recurring. Done todos never count. */
export function countOpenTodos(todos: readonly CountableTodo[]): OpenTodoCounts {
  let open = 0;
  let recurring = 0;
  for (const todo of todos) {
    if (!isOpenStatus(todo.status)) continue;
    open += 1;
    if (todo.recurrence != null) recurring += 1;
  }
  return { open, recurring };
}

/**
 * Would adding to the current counts break a cap? Returns the reason, or null
 * when the write is allowed.
 *
 * `adding.open` is true when the write creates (or reopens) an open todo;
 * `adding.recurring` is true when the write adds one more open recurring todo
 * (a new recurring todo, or an open one edited to recur).
 */
export function capReason(
  counts: OpenTodoCounts,
  adding: { open: boolean; recurring: boolean },
): TodoCapReason | null {
  if (adding.open && counts.open >= MAX_OPEN_TODOS) return "open_cap";
  if (adding.recurring && counts.recurring >= MAX_OPEN_RECURRING) return "recurring_cap";
  return null;
}

/** Client-side check: can the user add one more open todo (recurring or not)? */
export function canAddOpen(todos: readonly CountableTodo[], recurring = false): boolean {
  return capReason(countOpenTodos(todos), { open: true, recurring }) === null;
}
