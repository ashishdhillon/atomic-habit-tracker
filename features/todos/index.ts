/**
 * Todos feature — client-safe public API.
 *
 * Pure rules shared by the server and the UI: caps, recurrence, calendar
 * helpers and list/board/week grouping. Database code lives behind
 * `@/features/todos/server`, server actions behind `@/features/todos/actions`.
 * Zod schemas (`/contracts`) are deliberately NOT re-exported here.
 */

export { addDays, isMonday, isValidDayKey, mondayOf, trustedClientDay, trustedClientDays, weekdayOf } from "./model/day-keys";
export { DONE_RETENTION_DAYS, doneRetentionCutoff } from "./model/done-retention";
export { isRecurring, nextDueDate, occurrencesBetween } from "./model/recurrence";
export {
  addScheduledDay,
  canPickDays,
  isScheduledOn,
  moveScheduledDay,
  passesOpenDay,
  removeScheduledDay,
  skipOccurrence,
} from "./model/todo-schedule";
export {
  MAX_OPEN_RECURRING,
  MAX_OPEN_TODOS,
  canAddOpen,
  capReason,
  countOpenTodos,
  isOpenStatus,
  type OpenTodoCounts,
  type TodoCapReason,
} from "./model/todo-caps";
export {
  groupForBoard,
  groupForList,
  groupForWeek,
  isOverdue,
  type TodoBoardColumns,
  type TodoListSections,
  type TodoWeekColumns,
  type TodoWeekDay,
} from "./model/todo-groups";
export { ESTIMATE_MAX_MINUTES, NOTES_MAX, SCHEDULE_DATES_MAX, TITLE_MAX } from "./model/todo-limits";
export { isPendingTodo } from "./model/todo-local";
export { applyTodoOrder, orderWithMoved } from "./model/todo-positions";
