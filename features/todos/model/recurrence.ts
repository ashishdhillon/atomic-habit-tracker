/**
 * Recurring todos ("chores") are stored one row per occurrence. When an
 * occurrence is completed, the server asks `nextDueDate()` when the next one
 * is due and inserts it. This file is pure: same input, same output.
 */

import type { TodoRecurrence } from "@/lib/types";

import { addDays, daysInMonth, dayKeyOf, weekdayOf } from "./day-keys";

/** Is this todo part of a repeating series? */
export function isRecurring(todo: { recurrence: TodoRecurrence | null | undefined }): boolean {
  return todo.recurrence != null;
}

/**
 * The due date of the next occurrence, strictly after `fromDueDate`.
 *
 * - daily: the following day.
 * - weekly: the first listed weekday after `fromDueDate` (the same weekday
 *   one week later when only that weekday is listed).
 * - monthly: the requested day of the month. Short months clamp to their
 *   last day (31st -> Feb 28/29), and the series returns to the requested day
 *   afterwards (31st -> Feb 28 -> Mar 31). If the requested day is still ahead
 *   in the current month, that date is used.
 * - dates: the first picked day after `fromDueDate`, or null when none is
 *   left (the series has ended).
 *
 * Throws a RangeError for input that validation should already have rejected:
 * a bad date, a weekly rule with no valid weekday, or a monthly day outside 1-31.
 */
export function nextDueDate(recurrence: TodoRecurrence, fromDueDate: string): string | null {
  switch (recurrence.kind) {
    case "daily":
      return addDays(fromDueDate, 1);
    case "weekly":
      return nextWeekly(recurrence.weekdays, fromDueDate);
    case "monthly":
      return nextMonthly(recurrence.day, fromDueDate);
    case "dates":
      // Validates the date as a side effect (throws on a bad key), like the other rules.
      weekdayOf(fromDueDate);
      return [...recurrence.dates].sort().find((date) => date > fromDueDate) ?? null;
  }
}

/**
 * Every day from `firstDue` onwards that falls inside `start`..`end`
 * (inclusive), following the repeat rule. Used to show the upcoming
 * occurrences of a repeating todo on the Week view before they exist as rows.
 */
export function occurrencesBetween(recurrence: TodoRecurrence, firstDue: string, start: string, end: string): string[] {
  const days: string[] = [];
  // Every rule depends only on the day it starts from, so a long-overdue todo
  // jumps straight to its first occurrence on or after `start` instead of
  // walking through every missed day (which could exhaust the guard below).
  let day: string | null = firstDue < start ? nextDueDate(recurrence, addDays(start, -1)) : firstDue;
  // From there a week holds at most seven days, and a "dates" list is capped, so this stays short.
  for (let guard = 0; day !== null && day <= end && guard < 400; guard += 1) {
    if (day >= start) days.push(day);
    day = nextDueDate(recurrence, day);
  }
  return days;
}

function nextWeekly(weekdays: number[], fromDueDate: string): string {
  const wanted = new Set(weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6));
  if (wanted.size === 0) {
    throw new RangeError("A weekly recurrence needs at least one weekday (0-6).");
  }
  // Look at the next seven days; at least one of them must be a wanted weekday.
  for (let offset = 1; offset <= 7; offset += 1) {
    const candidate = addDays(fromDueDate, offset);
    if (wanted.has(weekdayOf(candidate))) return candidate;
  }
  // Unreachable: seven consecutive days cover every weekday.
  throw new RangeError("No matching weekday found.");
}

function nextMonthly(day: number, fromDueDate: string): string {
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    throw new RangeError("A monthly recurrence needs a day between 1 and 31.");
  }
  // Validates the date as a side effect (throws on a bad key).
  weekdayOf(fromDueDate);
  const [year, month] = fromDueDate.split("-").map(Number);

  // Requested day in this month, pulled back to the month's last day if needed.
  const thisMonth = dayKeyOf(year, month, Math.min(day, daysInMonth(year, month)));
  if (thisMonth > fromDueDate) return thisMonth;

  // Otherwise the same rule in the next month (December rolls into January).
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return dayKeyOf(nextYear, nextMonth, Math.min(day, daysInMonth(nextYear, nextMonth)));
}
