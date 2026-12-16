"use client";

import { Check, Repeat } from "lucide-react";
import { useId, useState } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import { Button } from "@/components/ui";
import { useFocusTrap } from "@/components/useFocusTrap";
import {
  addScheduledDay,
  canAddOpen,
  canPickDays,
  isOpenStatus,
  isPendingTodo,
  isScheduledOn,
  removeScheduledDay,
} from "@/features/todos";
import { fmt } from "@/lib/helpers";
import type { Todo } from "@/lib/types";

import { QuickAdd } from "../todos/QuickAdd";
import styles from "./DayPicker.module.css";

interface DayPickerProps {
  /** The day being planned, YYYY-MM-DD. */
  day: string;
  onClose: () => void;
}

/** Short note under a todo's title: when it is due, or why it can't be picked here. */
function captionOf(todo: Todo): string {
  if (!canPickDays(todo)) return "Repeats on a rule - change it in Edit";
  if (todo.recurrence?.kind === "dates") return `On ${todo.recurrence.dates.length} days`;
  return todo.dueDate ? `Due ${fmt.short(todo.dueDate)}` : "No date";
}

/**
 * DayPicker — opened from a day in the Week view. Lists every open todo so
 * you can tick the ones to do that day; a todo can be ticked on several days
 * and stays one todo (it becomes a "specific days" series). Unticking takes
 * the day off again. Todos that repeat on a rule (e.g. every Monday) are
 * shown but locked, so their rule isn't silently replaced. You can also type
 * a brand-new todo straight onto the day.
 */
export function DayPicker({ day, onClose }: DayPickerProps) {
  const { todos, createTodo, updateTodo } = useStoreContext();
  const dialogRef = useFocusTrap<HTMLDivElement>(onClose);
  const titleId = useId();
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const open = todos.filter((todo) => isOpenStatus(todo.status));
  const dayName = `${fmt.weekday(day)} ${fmt.short(day)}`;

  // Each todo is locked only while its own change saves, so several can be ticked quickly.
  const toggle = async (todo: Todo) => {
    const patch = isScheduledOn(todo, day) ? removeScheduledDay(todo, day) : addScheduledDay(todo, day);
    // A todo still being created only has a temporary id the server doesn't know yet.
    if (!patch || busyIds.has(todo.id) || isPendingTodo(todo)) return;
    setBusyIds((ids) => new Set(ids).add(todo.id));
    await updateTodo(todo.id, patch);
    setBusyIds((ids) => {
      const next = new Set(ids);
      next.delete(todo.id);
      return next;
    });
  };

  return (
    <div ref={dialogRef} className="overlay" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className={`overlay-card ${styles.card}`}>
        <h2 id={titleId} className={styles.title}>
          Plan {dayName}
        </h2>
        <QuickAdd
          label={`New todo for ${dayName}`}
          placeholder="New todo for this day..."
          disabled={!canAddOpen(todos)}
          onAdd={(title, requestId) => createTodo({ title, dueDate: day, requestId })}
          autoFocus
        />
        {open.length > 0 ? (
          <ul className={styles.list} aria-label="Open todos">
            {open.map((todo) => {
              const on = isScheduledOn(todo, day);
              const locked = !canPickDays(todo);
              const pending = isPendingTodo(todo);
              return (
                <li key={todo.id}>
                  <button
                    type="button"
                    className={styles.option}
                    aria-pressed={on}
                    disabled={locked || pending || busyIds.has(todo.id)}
                    onClick={() => void toggle(todo)}
                  >
                    <span className={styles.tick} aria-hidden="true">
                      {on ? <Check size={14} strokeWidth={2.5} /> : null}
                    </span>
                    <span className={styles.text}>
                      <span className={styles.name}>{todo.title}</span>
                      <span className={styles.caption}>
                        {locked ? <Repeat aria-hidden="true" size={12} strokeWidth={2} /> : null}
                        {captionOf(todo)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={styles.empty}>No open todos yet. Type one above to add it to this day.</p>
        )}
        <div className={styles.actions}>
          <Button type="button" variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
