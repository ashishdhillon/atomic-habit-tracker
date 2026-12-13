import type { Todo } from "@/lib/types";

/** What the new-habit wizard starts with when a todo is turned into a habit. */
export interface TodoPrefill {
  todoId: string;
  todoTitle: string;
  name: string;
  identity: string;
}

/**
 * Look up the todo named in `?fromTodo=<id>` and turn it into wizard
 * defaults: its title becomes the habit name and its first identity becomes
 * the habit's identity. Returns null when the id is missing or unknown, so the
 * wizard simply starts empty.
 */
export function prefillFromTodo(todos: readonly Todo[], todoId: string | null): TodoPrefill | null {
  if (!todoId) return null;
  const todo = todos.find((item) => item.id === todoId);
  if (!todo) return null;
  return {
    todoId: todo.id,
    todoTitle: todo.title,
    name: todo.title.trim(),
    identity: todo.identities.find((label) => label.trim())?.trim() ?? "",
  };
}
