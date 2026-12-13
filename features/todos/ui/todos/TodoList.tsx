"use client";

import { Card } from "@/components/ui";
import { groupForList, type TodoListSections } from "@/features/todos";
import type { Habit, Todo } from "@/lib/types";

import styles from "./TodoList.module.css";
import { TodoRow } from "./TodoRow";

interface TodoListProps {
  todos: Todo[];
  today: string;
  habits: Habit[];
  onEdit: (todo: Todo) => void;
}

/** The open sections, in reading order. Done is shown last, folded away. */
const OPEN_SECTIONS: ReadonlyArray<{ key: Exclude<keyof TodoListSections, "done">; title: string }> = [
  { key: "favourites", title: "Favourites" },
  { key: "overdue", title: "Overdue" },
  { key: "today", title: "Today" },
  { key: "upcoming", title: "Upcoming" },
  { key: "noDate", title: "No date" },
];

/**
 * TodoList — the List tab: todos grouped into Favourites, Overdue, Today,
 * Upcoming and No date, with finished todos tucked into a collapsed "Done"
 * section at the bottom. Empty sections are hidden.
 */
export function TodoList({ todos, today, habits, onEdit }: TodoListProps) {
  const sections = groupForList(todos, today);
  const rows = (items: Todo[]) => (
    <ul className={styles.rows}>
      {items.map((todo) => (
        <TodoRow key={todo.id} todo={todo} today={today} habits={habits} onEdit={onEdit} />
      ))}
    </ul>
  );

  return (
    <div className={styles.sections}>
      {OPEN_SECTIONS.filter(({ key }) => sections[key].length > 0).map(({ key, title }) => (
        <section key={key} aria-labelledby={`todos-${key}`} className={styles.section}>
          <h2 id={`todos-${key}`} className={styles.heading}>
            {title} <span className={styles.count}>{sections[key].length}</span>
          </h2>
          <Card padding="none">{rows(sections[key])}</Card>
        </section>
      ))}
      {sections.done.length > 0 ? (
        <details className={styles.section}>
          <summary className={styles.summary}>
            Done <span className={styles.count}>{sections.done.length}</span>
          </summary>
          <Card padding="none">{rows(sections.done)}</Card>
        </details>
      ) : null}
    </div>
  );
}
