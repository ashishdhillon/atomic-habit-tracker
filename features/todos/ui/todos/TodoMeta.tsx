"use client";

import { Repeat } from "lucide-react";

import { useStoreContext } from "@/components/StoreProvider";
import { identityClaim } from "@/features/habits";
import { isOverdue } from "@/features/todos";
import { Badge } from "@/components/ui";
import type { Habit, Todo } from "@/lib/types";

import styles from "./TodoMeta.module.css";
import { dueLabel, estimateLabel, recurrenceLabel } from "./todo-labels";

interface TodoMetaProps {
  todo: Todo;
  today: string;
  /** The user's habits, to show linked habits by name. */
  habits: Habit[];
}

/**
 * TodoMeta — the small facts under a todo's title: when it is due (with an
 * "Overdue" badge when late), the time estimate, how it repeats, and the
 * habits and identities it supports. While a change to the todo is slow to
 * save it also says "Saving…" (or "Still saving…" once it is very slow).
 */
export function TodoMeta({ todo, today, habits }: TodoMetaProps) {
  const saving = useStoreContext().todoSaving[todo.id];
  const linked = habits.filter((habit) => todo.habitIds.includes(habit.id));
  const overdue = isOverdue(todo, today);
  const hasAny =
    saving || todo.dueDate || todo.estimateMinutes || todo.recurrence || linked.length > 0 || todo.identities.length > 0;
  if (!hasAny) return null;

  return (
    <div className={styles.meta}>
      {saving ? (
        <span className={styles.saving} role="status">
          {saving === "slow" ? "Still saving…" : "Saving…"}
        </span>
      ) : null}
      {todo.dueDate ? (
        <span className={styles.fact}>
          <span className={styles.visuallyHidden}>Due </span>
          {dueLabel(todo.dueDate, today)}
        </span>
      ) : null}
      {overdue ? <Badge tone="warning">Overdue</Badge> : null}
      {todo.estimateMinutes ? (
        <span className={styles.fact}>
          <span className={styles.visuallyHidden}>Estimate </span>
          {estimateLabel(todo.estimateMinutes)}
        </span>
      ) : null}
      {todo.recurrence ? (
        <span className={styles.fact}>
          <Repeat aria-hidden="true" className={styles.icon} />
          {recurrenceLabel(todo.recurrence)}
        </span>
      ) : null}
      {linked.map((habit) => (
        <Badge key={habit.id} tone="primary">
          {habit.name}
        </Badge>
      ))}
      {todo.identities.map((identity) => (
        <Badge key={identity}>{identityClaim(identity)}</Badge>
      ))}
    </div>
  );
}
