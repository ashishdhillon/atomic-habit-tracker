/**
 * Todo editor form logic — the editable fields as plain strings and lists,
 * how to fill them from an existing todo, how to check them, and how to turn
 * them into the draft/patch the store sends. Pure: no React, no I/O.
 */

import { addDays, ESTIMATE_MAX_MINUTES, mondayOf, NOTES_MAX, TITLE_MAX } from "@/features/todos";
import { fmt } from "@/lib/helpers";
import type { Todo, TodoDraft, TodoRecurrence } from "@/lib/types";

export type RecurrenceKind = "none" | TodoRecurrence["kind"];

export interface TodoFormState {
  title: string;
  notes: string;
  favorite: boolean;
  /** "" means no due date. */
  dueDate: string;
  /** Monday of the planned week, or "" for none. */
  weekOf: string;
  /** Minutes as typed (may be "" or invalid until checked). */
  estimate: string;
  recurrenceKind: RecurrenceKind;
  /** Weekly repeat days, 0 = Sunday ... 6 = Saturday. */
  weekdays: number[];
  /** Monthly repeat day of the month, as typed. */
  monthDay: string;
  habitIds: string[];
  identities: string[];
}

export type TodoFormField = "title" | "notes" | "estimate" | "recurrence" | "weekdays" | "monthDay";
export type TodoFormErrors = Partial<Record<TodoFormField, string>>;

/** The form for a brand-new todo. */
export function emptyTodoForm(): TodoFormState {
  return {
    title: "",
    notes: "",
    favorite: false,
    dueDate: "",
    weekOf: "",
    estimate: "",
    recurrenceKind: "none",
    weekdays: [],
    monthDay: "1",
    habitIds: [],
    identities: [],
  };
}

/** The form pre-filled from a saved todo (edit mode). */
export function todoToForm(todo: Todo): TodoFormState {
  const recurrence = todo.recurrence;
  return {
    title: todo.title,
    notes: todo.notes,
    favorite: todo.favorite,
    dueDate: todo.dueDate ?? "",
    weekOf: todo.weekOf ?? "",
    estimate: todo.estimateMinutes == null ? "" : String(todo.estimateMinutes),
    recurrenceKind: recurrence?.kind ?? "none",
    weekdays: recurrence?.kind === "weekly" ? [...recurrence.weekdays] : [],
    monthDay: recurrence?.kind === "monthly" ? String(recurrence.day) : "1",
    habitIds: [...todo.habitIds],
    identities: [...todo.identities],
  };
}

/** A whole number typed in a box, or null when it is not one. */
function wholeNumber(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  return Number(value.trim());
}

/** Check the form; returns one plain-English message per field that is wrong. */
export function validateTodoForm(form: TodoFormState): TodoFormErrors {
  const errors: TodoFormErrors = {};
  const title = form.title.trim();
  if (!title) errors.title = "Give the todo a title.";
  else if (title.length > TITLE_MAX) errors.title = `Keep the title to ${TITLE_MAX} characters or fewer.`;
  if (form.notes.trim().length > NOTES_MAX) errors.notes = `Keep notes to ${NOTES_MAX} characters or fewer.`;
  if (form.estimate.trim()) {
    const minutes = wholeNumber(form.estimate);
    if (minutes === null || minutes < 1 || minutes > ESTIMATE_MAX_MINUTES) {
      errors.estimate = `Use whole minutes from 1 to ${ESTIMATE_MAX_MINUTES}.`;
    }
  }
  if (form.recurrenceKind !== "none" && !form.dueDate) errors.recurrence = "A repeating todo needs a due date.";
  if (form.recurrenceKind === "weekly" && form.weekdays.length === 0) errors.weekdays = "Pick at least one weekday.";
  if (form.recurrenceKind === "monthly") {
    const day = wholeNumber(form.monthDay);
    if (day === null || day < 1 || day > 31) errors.monthDay = "Pick a day from 1 to 31.";
  }
  return errors;
}

/** The repeat rule the form describes, or null for "does not repeat". */
function recurrenceOf(form: TodoFormState): TodoRecurrence | null {
  switch (form.recurrenceKind) {
    case "daily":
      return { kind: "daily" };
    case "weekly":
      return { kind: "weekly", weekdays: [...form.weekdays].sort((a, b) => a - b) };
    case "monthly":
      return { kind: "monthly", day: Number(form.monthDay) };
    default:
      return null;
  }
}

/** Turn a valid form into what the store sends (all fields, so edits are complete). */
export function formToDraft(form: TodoFormState): Required<Omit<TodoDraft, "status">> {
  return {
    title: form.title.trim(),
    notes: form.notes.trim(),
    favorite: form.favorite,
    dueDate: form.dueDate || null,
    weekOf: form.weekOf || null,
    estimateMinutes: form.estimate.trim() ? Number(form.estimate.trim()) : null,
    recurrence: recurrenceOf(form),
    habitIds: form.habitIds,
    identities: form.identities,
  };
}

export interface WeekOption {
  value: string;
  label: string;
}

/**
 * The weeks offered in the "Plan for week" picker: this week and the next
 * two, plus the todo's current week when it is some other week.
 */
export function weekOptions(today: string, current: string): WeekOption[] {
  const thisMonday = mondayOf(today);
  const names = ["This week", "Next week", "Week after next"];
  const options = names.map((name, index) => {
    const value = addDays(thisMonday, index * 7);
    return { value, label: `${name} (from ${fmt.short(value)})` };
  });
  if (current && !options.some((option) => option.value === current)) {
    options.push({ value: current, label: `Week of ${fmt.short(current)}` });
  }
  return options;
}

/** Repeat-day toggles in Monday-first order (values use 0 = Sunday). */
export const WEEKDAY_CHOICES: ReadonlyArray<{ value: number; short: string; long: string }> = [
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
  { value: 0, short: "Sun", long: "Sunday" },
];
