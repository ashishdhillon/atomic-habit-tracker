/**
 * Where a todo lands when it is dragged or "moved to" a column on the Board or
 * Week view. After every move the whole target column is renumbered 0, 1, 2...
 * in its new display order (see `reorderTodosAction`), so two cards can never
 * share a number and end up in the wrong order.
 */

import type { Todo } from "@/lib/types";

/**
 * A column's todo ids in their new order after `movedId` is placed at `index`.
 * `columnIds` is the column in display order; if the moved todo is already in
 * it, it is taken out first. `index` counts positions in the column WITHOUT it.
 */
export function orderWithMoved(columnIds: readonly string[], movedId: string, index: number): string[] {
  const rest = columnIds.filter((id) => id !== movedId);
  const at = Math.min(Math.max(index, 0), rest.length);
  return [...rest.slice(0, at), movedId, ...rest.slice(at)];
}

/** Give each listed todo its index in `orderedIds` as its position; others are untouched. */
export function applyTodoOrder(todos: readonly Todo[], orderedIds: readonly string[]): Todo[] {
  const indexOf = new Map(orderedIds.map((id, index) => [id, index]));
  return todos.map((todo) => {
    const position = indexOf.get(todo.id);
    return position === undefined || position === todo.position ? todo : { ...todo, position };
  });
}