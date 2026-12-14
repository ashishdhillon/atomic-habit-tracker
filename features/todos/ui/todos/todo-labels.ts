/**
 * Short, human labels for a todo's due date, estimate and repeat rule, shown
 * on list rows and board/week cards. Pure helpers (no React).
 */

import { addDays } from "@/features/todos";
import { fmt } from "@/lib/helpers";
import type { TodoRecurrence, TodoStatus } from "@/lib/types";

/** "Today", "Tomorrow", "Yesterday" or a short date such as "Jan 7". */
export function dueLabel(dueDate: string, today: string): string {
  if (dueDate === today) return "Today";
  if (dueDate === addDays(today, 1)) return "Tomorrow";
  if (dueDate === addDays(today, -1)) return "Yesterday";
  return fmt.short(dueDate);
}

/** "25 min", "1 h" or "1 h 30 min". */
export function estimateLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Daily", "Weekly: Mon, Thu" or "Monthly: day 15". */
export function recurrenceLabel(recurrence: TodoRecurrence): string {
  switch (recurrence.kind) {
    case "daily":
      return "Daily";
    case "weekly": {
      // Show Monday first, Sunday last, like the editor.
      const days = [...recurrence.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      return `Weekly: ${days.map((day) => WEEKDAY_SHORT[day]).join(", ")}`;
    }
    case "monthly":
      return `Monthly: day ${recurrence.day}`;
    case "dates":
      return recurrence.dates.length === 1 ? "On 1 day" : `On ${recurrence.dates.length} days`;
  }
}

/** Column names for each status. */
export const STATUS_LABELS: Readonly<Record<TodoStatus, string>> = {
  todo: "To do",
  doing: "Doing",
  done: "Done",
};
