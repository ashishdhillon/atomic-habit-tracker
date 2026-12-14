/**
 * How todos are arranged on screen. Pure functions over a list of todos and
 * "today" (a YYYY-MM-DD day key passed in by the caller), used by the List,
 * Board and Week views.
 */

import type { Todo, TodoStatus } from "@/lib/types";

import { addDays, mondayOf } from "./day-keys";
import { nextDueDate, occurrencesBetween } from "./recurrence";
import { isOpenStatus } from "./todo-caps";

export interface TodoListSections {
  favourites: Todo[];
  overdue: Todo[];
  today: Todo[];
  upcoming: Todo[];
  noDate: Todo[];
  done: Todo[];
}

export type TodoBoardColumns = Record<TodoStatus, Todo[]>;

export interface TodoWeekDay {
  /** The day this column shows (YYYY-MM-DD). */
  date: string;
  todos: Todo[];
  /**
   * Repeating todos that will come back on this day: their open row is due on
   * an earlier day, so these are previews, not rows of their own.
   */
  upcoming: Todo[];
}

export interface TodoWeekColumns {
  /** Monday of the week shown. */
  weekStart: string;
  /** Seven columns, Monday first. */
  days: TodoWeekDay[];
  /** Open todos with no due date, ready to be dragged or picked onto a day. */
  unscheduled: Todo[];
}

/** Order within a column: the user's manual position, then oldest first as a tie-break. */
function byPosition(a: Todo, b: Todo): number {
  return a.position - b.position || a.createdAt.localeCompare(b.createdAt);
}

/** Dated sections read best soonest-first; position breaks ties on the same day. */
function byDueDate(a: Todo, b: Todo): number {
  return (a.dueDate ?? "").localeCompare(b.dueDate ?? "") || byPosition(a, b);
}

/**
 * Newest completion first, so Done shows what was just finished; on the same
 * day the most recently changed comes first. Done has no manual order.
 */
function byCompletedDesc(a: Todo, b: Todo): number {
  return (
    (b.completedOn ?? "").localeCompare(a.completedOn ?? "") ||
    b.updatedAt.localeCompare(a.updatedAt) ||
    a.id.localeCompare(b.id)
  );
}

/** An open todo whose due date is before today. Done todos are never overdue. */
export function isOverdue(todo: Todo, today: string): boolean {
  return isOpenStatus(todo.status) && todo.dueDate !== null && todo.dueDate < today;
}

/**
 * List view sections. Each todo appears exactly once:
 * - done todos go to Done;
 * - open favourites go to Favourites, even when overdue (the card shows an
 *   overdue badge via `isOverdue`);
 * - other open todos go to Overdue, Today, Upcoming or No date by due date.
 */
export function groupForList(todos: readonly Todo[], today: string): TodoListSections {
  const sections: TodoListSections = { favourites: [], overdue: [], today: [], upcoming: [], noDate: [], done: [] };
  for (const todo of todos) {
    if (!isOpenStatus(todo.status)) sections.done.push(todo);
    else if (todo.favorite) sections.favourites.push(todo);
    else if (todo.dueDate === null) sections.noDate.push(todo);
    else if (todo.dueDate < today) sections.overdue.push(todo);
    else if (todo.dueDate === today) sections.today.push(todo);
    else sections.upcoming.push(todo);
  }
  sections.favourites.sort(byPosition);
  sections.overdue.sort(byDueDate);
  sections.today.sort(byPosition);
  sections.upcoming.sort(byDueDate);
  sections.noDate.sort(byPosition);
  sections.done.sort(byCompletedDesc);
  return sections;
}

/** Board view: one column per status. To do and Doing follow the manual order; Done is newest completion first. */
export function groupForBoard(todos: readonly Todo[]): TodoBoardColumns {
  const columns: TodoBoardColumns = { todo: [], doing: [], done: [] };
  for (const todo of todos) columns[todo.status].push(todo);
  columns.todo.sort(byPosition);
  columns.doing.sort(byPosition);
  columns.done.sort(byCompletedDesc);
  return columns;
}

/**
 * A Week column: open cards first in their manual order, then done cards
 * newest completion first (done cards have no manual order, as on the Board).
 */
function byOpenThenDone(a: Todo, b: Todo): number {
  const aDone = !isOpenStatus(a.status);
  const bDone = !isOpenStatus(b.status);
  if (aDone !== bDone) return aDone ? 1 : -1;
  return aDone ? byCompletedDesc(a, b) : byPosition(a, b);
}

/**
 * Week view for the Monday-Sunday week containing `today`.
 * - A todo due on one of the seven days sits in that day's column (any status).
 * - An open repeating todo is also previewed (`upcoming`) on its later
 *   occurrences inside the week.
 * - An open todo with no due date sits in `unscheduled`.
 * - Everything else is outside this week and is not shown.
 * In every column open cards come first (manual order), then done cards.
 */
export function groupForWeek(todos: readonly Todo[], today: string): TodoWeekColumns {
  const weekStart = mondayOf(today);
  const weekEnd = addDays(weekStart, 6);
  const days: TodoWeekDay[] = Array.from({ length: 7 }, (_, index) => ({
    date: addDays(weekStart, index),
    todos: [],
    upcoming: [],
  }));
  const dayIndex = new Map(days.map((day, index) => [day.date, index]));
  const unscheduled: Todo[] = [];

  for (const todo of todos) {
    const open = isOpenStatus(todo.status);
    if (todo.dueDate === null) {
      if (open) unscheduled.push(todo);
      continue;
    }
    const index = dayIndex.get(todo.dueDate);
    if (index !== undefined) days[index].todos.push(todo);
    if (!open || !todo.recurrence || todo.dueDate > weekEnd) continue;
    const following = nextDueDate(todo.recurrence, todo.dueDate);
    if (following === null) continue;
    for (const date of occurrencesBetween(todo.recurrence, following, weekStart, weekEnd)) {
      days[dayIndex.get(date) as number].upcoming.push(todo);
    }
  }

  for (const day of days) {
    day.todos.sort(byOpenThenDone);
    day.upcoming.sort(byPosition);
  }
  unscheduled.sort(byPosition);
  return { weekStart, days, unscheduled };
}
