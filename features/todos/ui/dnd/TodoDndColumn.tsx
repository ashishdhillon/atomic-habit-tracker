"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { ReactNode } from "react";

import type { Habit, Todo } from "@/lib/types";

import styles from "./TodoDndColumn.module.css";
import type { MoveTarget } from "./MoveMenu";
import { TodoCard } from "./TodoCard";

export interface TodoColumnSpec {
  /** Stable id: a status ("todo") on the Board, a day key or "week" on the Week view. */
  id: string;
  title: string;
  /** Small text under the title, e.g. the date. */
  caption?: string;
  /** Name used in the Move to menu and announcements (defaults to the title). */
  label?: string;
  /** Marks the column as today (Week view): highlighted and aria-current="date". */
  current?: boolean;
  todos: Todo[];
}

/** The droppable id for a column (prefixed so it can never clash with a todo id). */
export const columnDropId = (columnId: string) => `column:${columnId}`;

interface TodoDndColumnProps {
  column: TodoColumnSpec;
  today: string;
  habits: Habit[];
  /** Every column, used to build each card's "Move to..." choices. */
  allTargets: readonly MoveTarget[];
  onMoveTo: (todo: Todo, targetId: string) => void;
  onEdit: (todo: Todo) => void;
  emptyText?: ReactNode;
}

/** TodoDndColumn — one column (status, day or week lane) that cards can be dropped into. */
export function TodoDndColumn({ column, today, habits, allTargets, onMoveTo, onEdit, emptyText }: TodoDndColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: columnDropId(column.id), data: { columnId: column.id } });
  const headingId = `todo-column-${column.id}`;
  const targets = allTargets.filter((target) => target.id !== column.id);
  const className = [styles.column, isOver ? styles.over : "", column.current ? styles.current : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <section
      ref={setNodeRef}
      className={className}
      aria-labelledby={headingId}
      aria-current={column.current ? "date" : undefined}
    >
      <header className={styles.header}>
        <h2 id={headingId} className={styles.title}>
          {column.title}
          {column.caption ? <span className={styles.caption}> {column.caption}</span> : null}
        </h2>
        <span className={styles.count} aria-label={`${column.todos.length} todos`}>
          {column.todos.length}
        </span>
      </header>
      <SortableContext id={column.id} items={column.todos.map((todo) => todo.id)} strategy={verticalListSortingStrategy}>
        <ul className={styles.cards}>
          {column.todos.map((todo) => (
            <TodoCard
              key={todo.id}
              todo={todo}
              columnId={column.id}
              today={today}
              habits={habits}
              targets={targets}
              onMoveTo={(targetId) => onMoveTo(todo, targetId)}
              onEdit={onEdit}
            />
          ))}
        </ul>
      </SortableContext>
      {column.todos.length === 0 ? <p className={styles.empty}>{emptyText ?? "Drop a todo here"}</p> : null}
    </section>
  );
}
