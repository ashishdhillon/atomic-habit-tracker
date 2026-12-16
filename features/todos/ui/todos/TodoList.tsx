"use client";

import { Button, Card } from "@/components/ui";
import { groupForList, type TodoListSections } from "@/features/todos";
import type { DoneHistory, Habit, Todo } from "@/lib/types";

import { DoneCleanupNotice, EarlierDoneMonths } from "./DoneHistory";

import styles from "./TodoList.module.css";
import { TodoRow } from "./TodoRow";

interface TodoListProps {
  todos: Todo[];
  today: string;
  habits: Habit[];
  onEdit: (todo: Todo) => void;
  /** Paging for done todos older than the loaded 30 days ("Load older"). */
  olderDone?: { hasMore: boolean; loading: boolean; onLoad: () => void };
  /** Done todos past the 90-day retention window, as monthly totals. */
  doneHistory?: DoneHistory;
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
export function TodoList({ todos, today, habits, onEdit, olderDone, doneHistory }: TodoListProps) {
  const earlierMonths = doneHistory?.months ?? [];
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
      {sections.done.length > 0 || olderDone?.hasMore || earlierMonths.length > 0 ? (
        <details className={styles.section}>
          <summary className={styles.summary}>
            Done <span className={styles.count}>{sections.done.length}</span>
          </summary>
          {sections.done.length > 0 ? <Card padding="none">{rows(sections.done)}</Card> : null}
          {/* Todos finished more than 30 days ago are fetched a page at a time. */}
          {olderDone?.hasMore ? (
            <div className={styles.loadOlder}>
              <Button variant="ghost" size="sm" loading={olderDone.loading} onClick={olderDone.onLoad}>
                Load older
              </Button>
            </div>
          ) : null}
          <DoneCleanupNotice pending={doneHistory?.cleanupPending ?? false} />
          {/* Older than that, only monthly totals are kept; shown once paging has ended. */}
          {olderDone?.hasMore ? null : <EarlierDoneMonths months={earlierMonths} />}
        </details>
      ) : null}
    </div>
  );
}
