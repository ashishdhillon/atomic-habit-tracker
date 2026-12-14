/**
 * Date maths for the "On specific days" calendar in the todo editor: the days
 * shown for a month, the "rest of this week" quick picks, and which picked
 * day the todo should be due on next. Pure: no React, no I/O.
 */

import { addDays, mondayOf, weekdayOf } from "@/features/todos";

/** First day of the month containing `day`, as YYYY-MM-01. */
export function monthOf(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/** First day of the month `offset` months away from `month` (YYYY-MM-01). */
export function shiftMonth(month: string, offset: number): string {
  const date = new Date(`${month}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset, 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Every day shown in a month view, Monday first: whole weeks from the Monday
 * on or before the 1st to the Sunday on or after the last day. Days from the
 * neighbouring months fill the first and last rows.
 */
export function monthGrid(month: string): string[] {
  const last = addDays(shiftMonth(month, 1), -1);
  const end = addDays(mondayOf(last), 6);
  const days: string[] = [];
  for (let day = mondayOf(month); day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}

/**
 * Quick pick: every remaining day of this week from `today` to Sunday, or
 * only the remaining Monday-to-Friday days when `weekdaysOnly` is set.
 * Past days are left out because a todo can't be planned in the past.
 */
export function restOfWeek(today: string, weekdaysOnly: boolean): string[] {
  const sunday = addDays(mondayOf(today), 6);
  const days: string[] = [];
  for (let day = today; day <= sunday; day = addDays(day, 1)) {
    const weekday = weekdayOf(day);
    if (!weekdaysOnly || (weekday >= 1 && weekday <= 5)) days.push(day);
  }
  return days;
}

/**
 * Which picked day the todo should be due on next: the first one on or after
 * `from` (today, or the todo's current due day when that is earlier), so days
 * already done in the past are not brought back. Falls back to the last pick
 * when every pick is in the past. Expects `dates` sorted and non-empty.
 */
export function nextPickedDay(dates: readonly string[], from: string): string {
  return dates.find((day) => day >= from) ?? dates[dates.length - 1];
}
