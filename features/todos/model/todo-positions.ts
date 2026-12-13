/**
 * Where a todo lands when it is dragged or "moved to" a column on the Board or
 * Week view. Positions are whole numbers that only need to sort correctly, so
 * we pick a number between the neighbours instead of renumbering every card.
 */

import type { Todo } from "@/lib/types";

/** Highest position the server accepts (see the move contract). */
export const MAX_POSITION = 100_000;

const clamp = (value: number) => Math.min(MAX_POSITION, Math.max(0, value));

/**
 * The position for a todo dropped at `index` in a column.
 * `column` is the column's todos in display order WITHOUT the moved todo.
 * - empty column: 0;
 * - at the end: one after the last card;
 * - at the top: one before the first card (never below 0);
 * - between two cards: halfway between them (or right after the upper card
 *   when there is no gap; ties fall back to creation order).
 */
export function positionForDrop(column: readonly Pick<Todo, "position">[], index: number): number {
  if (column.length === 0) return 0;
  if (index >= column.length) return clamp(column[column.length - 1].position + 1);
  if (index <= 0) return clamp(column[0].position - 1);
  const above = column[index - 1].position;
  const below = column[index].position;
  return clamp(below - above > 1 ? Math.floor((above + below) / 2) : above + 1);
}

/** The position for a todo added to the end of a column ("Move to..."). */
export function positionAtEnd(column: readonly Pick<Todo, "position">[]): number {
  return positionForDrop(column, column.length);
}
