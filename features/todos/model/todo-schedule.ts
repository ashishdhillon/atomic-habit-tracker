/**
 * Scheduling one todo on several calendar days without copying it.
 *
 * A todo picked for several days becomes a "specific days" series
 * (`recurrence.kind === "dates"`): one open row whose due date is the next
 * picked day; finishing it brings up the following day (see `nextDueDate`).
 * These pure helpers work out the edit (a `TodoPatch`) for the Week view's
 * day picker and for "delete only this one". No React, no I/O.
 */

import type { Todo, TodoPatch } from "@/lib/types";

import { mondayOf } from "./day-keys";
import { nextDueDate, occurrencesBetween } from "./recurrence";

/** The days a todo is scheduled on that we know about without asking the server. */
function scheduledDays(todo: Todo): string[] {
  if (todo.recurrence?.kind === "dates") return todo.recurrence.dates;
  return todo.dueDate ? [todo.dueDate] : [];
}

/**
 * True when the todo still comes up on `day`: its open occurrence is due
 * then, or a later occurrence (a picked day or the repeat rule) falls on it.
 * Days before the open occurrence were already completed, so they don't count.
 */
export function isScheduledOn(todo: Todo, day: string): boolean {
  const { dueDate, recurrence } = todo;
  if (dueDate === day) return true;
  if (!recurrence) return false;
  if (recurrence.kind === "dates") return recurrence.dates.includes(day) && (!dueDate || day > dueDate);
  return dueDate !== null && day > dueDate && occurrencesBetween(recurrence, dueDate, day, day).length > 0;
}

/**
 * True when dragging a "specific days" todo from its open day to `day` would
 * jump over another picked day that is still to do. The open row would then
 * become due on that skipped day, so the card would not land where it was
 * dropped; the Week view refuses such a move instead.
 */
export function passesOpenDay(todo: Todo, day: string): boolean {
  const { dueDate, recurrence } = todo;
  if (recurrence?.kind !== "dates" || !dueDate || day <= dueDate) return false;
  return recurrence.dates.some((picked) => picked > dueDate && picked < day);
}

/**
 * Can the day picker add or remove days for this todo? Todos that repeat by a
 * rule (daily, weekly, monthly) are changed in the editor instead, so the
 * picker never silently replaces their rule.
 */
export function canPickDays(todo: Todo): boolean {
  return todo.recurrence === null || todo.recurrence.kind === "dates";
}

/**
 * A list of picked days as the edit to save: one day is a plain due date,
 * several are a series. In a series, days before the open occurrence were
 * already completed, so they are dropped (otherwise the open todo could fall
 * back onto a done day); only `picked`, a day chosen right now, may be earlier.
 */
function scheduleFor(days: string[], current: Todo, picked?: string): TodoPatch {
  const floor = current.recurrence?.kind === "dates" ? current.dueDate : null;
  const sorted = Array.from(new Set(days))
    .filter((day) => !floor || day >= floor || day === picked)
    .sort();
  if (sorted.length === 0) return { dueDate: null, recurrence: null };
  if (sorted.length === 1) return { dueDate: sorted[0], recurrence: null };
  // Keep the open row on its current day when it is still picked; otherwise
  // the earliest picked day that is not before it (so done history stays done).
  const from = current.dueDate ?? sorted[0];
  const dueDate = sorted.includes(from) ? from : (sorted.find((day) => day > from) ?? sorted[sorted.length - 1]);
  return { dueDate, recurrence: { kind: "dates", dates: sorted } };
}

/**
 * The edit that also schedules the todo on `day` (the Week view's day picker).
 * Null when there is nothing to do (already on that day, or a rule-based repeat).
 * An earlier day than the current one becomes the next due day.
 */
export function addScheduledDay(todo: Todo, day: string): TodoPatch | null {
  if (!canPickDays(todo) || isScheduledOn(todo, day)) return null;
  const patch = scheduleFor([...scheduledDays(todo), day], todo, day);
  if (todo.dueDate && day < todo.dueDate) return { ...patch, dueDate: day };
  return patch;
}

/** The edit that takes `day` off the todo's schedule, or null when it is not on it. */
export function removeScheduledDay(todo: Todo, day: string): TodoPatch | null {
  if (!canPickDays(todo) || !isScheduledOn(todo, day)) return null;
  return scheduleFor(
    scheduledDays(todo).filter((item) => item !== day),
    todo,
  );
}

/**
 * The edit for dragging a "specific days" todo from its current day to `day`
 * in the Week view: that one day is swapped for the new one and the rest of
 * the series stays as it was. Null for any other kind of todo (a plain due
 * date change is enough for those).
 */
export function moveScheduledDay(todo: Todo, day: string): TodoPatch | null {
  if (todo.recurrence?.kind !== "dates" || !todo.dueDate || todo.dueDate === day) return null;
  const from = todo.dueDate;
  const patch = scheduleFor([...todo.recurrence.dates.filter((item) => item !== from), day], todo, day);
  return day < from ? { ...patch, dueDate: day } : patch;
}

/**
 * "Delete only this one" for a repeating todo: move the open row on to the
 * next occurrence instead of deleting the series. Null means there is no
 * next occurrence, so the caller should delete the todo outright.
 */
export function skipOccurrence(todo: Todo): TodoPatch | null {
  const recurrence = todo.recurrence;
  if (!recurrence || !todo.dueDate) return null;
  const next = nextDueDate(recurrence, todo.dueDate);
  if (next === null) return null;
  // Keep a week allocation in step with the new due date, as completing does.
  const weekOf = todo.weekOf ? mondayOf(next) : null;
  if (recurrence.kind !== "dates") return { dueDate: next, weekOf };
  const dates = recurrence.dates.filter((date) => date !== todo.dueDate);
  return { dueDate: next, weekOf, recurrence: { kind: "dates", dates } };
}
