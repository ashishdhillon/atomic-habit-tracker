import Link from "next/link";

import { Badge, Card } from "@/components/ui";
import { isOverdue } from "@/features/todos";
import { fmt } from "@/lib/helpers";
import type { Todo } from "@/lib/types";

import styles from "./RelatedTodos.module.css";

/** How many recently finished todos to show under the open ones. */
const MAX_DONE_SHOWN = 5;

interface RelatedTodosProps {
  habitId: string;
  todos: readonly Todo[];
  today: string;
}

const STATUS_LABEL: Record<Todo["status"], string> = { todo: "To do", doing: "Doing", done: "Done" };

/**
 * RelatedTodos — the todos linked to this habit, shown on its detail page.
 * Open todos come first (soonest due first), then the few most recently
 * completed. Each one links to /todos, where it can be edited.
 */
export function RelatedTodos({ habitId, todos, today }: RelatedTodosProps) {
  const linked = todos.filter((todo) => todo.habitIds.includes(habitId));
  const open = linked
    .filter((todo) => todo.status !== "done")
    .sort((a, b) => (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31"));
  const done = linked
    .filter((todo) => todo.status === "done")
    .sort((a, b) => (b.completedOn ?? "").localeCompare(a.completedOn ?? ""))
    .slice(0, MAX_DONE_SHOWN);
  const shown = [...open, ...done];

  return (
    <Card as="section" padding="lg" aria-labelledby="related-todos-heading" className={styles.card}>
      <h2 id="related-todos-heading" className={styles.title}>
        Related todos
      </h2>
      {shown.length === 0 ? (
        <p className={styles.empty}>No todos are linked to this habit yet.</p>
      ) : (
        <ul className={styles.list} role="list">
          {shown.map((todo) => (
            <li key={todo.id} className={styles.item}>
              <Link href="/todos" className={todo.status === "done" ? styles.doneLink : styles.link}>
                {todo.title}
              </Link>
              <span className={styles.meta}>
                {STATUS_LABEL[todo.status]}
                {todo.dueDate && todo.status !== "done" ? ` · due ${fmt.short(todo.dueDate)}` : null}
              </span>
              {isOverdue(todo, today) ? <Badge tone="danger">Overdue</Badge> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
