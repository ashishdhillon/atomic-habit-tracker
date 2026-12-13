/**
 * Friendly explanations for why the server refused a todo change. The server
 * sends a short reason code (not an error message, because Next.js strips
 * server-action error text in production); the store turns it into words.
 */

import { MAX_OPEN_RECURRING, MAX_OPEN_TODOS, type TodoCapReason } from "./todo-caps";

export type TodoRefusalReason = TodoCapReason | "invalid_habit" | "not_found" | "recurrence_needs_due_date";

export const TODO_REFUSAL_MESSAGES: Readonly<Record<TodoRefusalReason, string>> = {
  open_cap: `You can have at most ${MAX_OPEN_TODOS} open todos. Finish or delete one first.`,
  recurring_cap: `You can have at most ${MAX_OPEN_RECURRING} recurring todos. Finish or stop repeating one first.`,
  invalid_habit: "One of the linked habits no longer exists. Pick your habits again.",
  not_found: "That todo no longer exists. It may have been deleted elsewhere.",
  recurrence_needs_due_date: "A repeating todo needs a due date.",
};

/** The message for a refusal code (falls back to a generic line for unknown codes). */
export function todoRefusalMessage(reason: string): string {
  return TODO_REFUSAL_MESSAGES[reason as TodoRefusalReason] ?? "Please try again.";
}
