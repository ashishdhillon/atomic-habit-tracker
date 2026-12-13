/**
 * Pure maths for drag-and-drop on the Board and Week views: given where a card
 * was dropped, work out the column it goes to and that column's new order. Kept apart
 * from the React code so it can be unit tested without a browser.
 */

import { isOpenStatus, orderWithMoved } from "@/features/todos";
import type { Todo } from "@/lib/types";

export interface DropColumn {
  id: string;
  todos: readonly Todo[];
}

/** What the card was dropped on: another card or an empty part of a column. */
export interface DropOver {
  /** The id of the card or column under the pointer. */
  id: string;
  /** The column that card or area belongs to. */
  columnId: string;
}

export interface DropResult {
  columnId: string;
  /** Where the card lands in the target column (0 = top). */
  index: number;
  /** Every todo id in the target column, in its new order (the moved card included). */
  orderedIds: string[];
}

/**
 * Where the dragged todo `activeId` should go, or null when nothing changes
 * (dropped outside every column, or back where it started).
 */
export function resolveDrop(columns: readonly DropColumn[], activeId: string, over: DropOver | null): DropResult | null {
  if (!over || over.id === activeId) return null;
  const target = columns.find((column) => column.id === over.columnId);
  if (!target) return null;

  const source = columns.find((column) => column.todos.some((todo) => todo.id === activeId));
  const fromIndex = source ? source.todos.findIndex((todo) => todo.id === activeId) : -1;
  const sameColumn = source?.id === target.id;
  const rest = target.todos.filter((todo) => todo.id !== activeId);
  const overIndex = target.todos.findIndex((todo) => todo.id === over.id);

  // Dropped on the column itself: go to the bottom. Dropped on a card: take
  // that card's slot. (Moving down inside one column this lands just after the
  // card, because the dragged card no longer sits above it; otherwise just before.)
  const wanted = overIndex === -1 ? rest.length : overIndex;
  // Done cards always sit below the open ones, so an open card dropped among
  // (or after) them lands at the end of the open cards instead.
  const active = source?.todos[fromIndex];
  const openCount = rest.filter((todo) => isOpenStatus(todo.status)).length;
  const index = active && isOpenStatus(active.status) ? Math.min(wanted, openCount) : wanted;

  if (sameColumn && index === fromIndex) return null;
  const orderedIds = orderWithMoved(
    rest.map((todo) => todo.id),
    activeId,
    index,
  );
  return { columnId: target.id, index, orderedIds };
}
