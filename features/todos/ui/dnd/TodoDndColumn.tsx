"use client";

import { useDroppable } from "@dnd-kit/core";
import { rectSortingStrategy, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Plus, Repeat } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";

import { isOpenStatus } from "@/features/todos";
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
  /** Repeating todos that come back on this day (Week view): shown as previews, not draggable. */
  upcoming?: Todo[];
  /** Text shown when the column is empty. */
  emptyText?: string;
  /** Lay the cards out in a wrapping row across the full width (the Week view's Unscheduled row). */
  wide?: boolean;
}

/** The droppable id for a column (prefixed so it can never clash with a todo id). */
export const columnDropId = (columnId: string) => `column:${columnId}`;

/** "Move to..." choices that reorder a card one place within its own column. */
export const MOVE_UP = "step:up";
export const MOVE_DOWN = "step:down";

/**
 * Up/down choices for the card at `index`, so touch and keyboard users can
 * reorder without dragging. Only open cards are ranked (done cards are sorted
 * by completion), so a step is offered only when the neighbour is open too.
 */
function stepTargets(todos: readonly Todo[], index: number): MoveTarget[] {
  const open = (todo: Todo | undefined) => todo !== undefined && isOpenStatus(todo.status);
  if (!open(todos[index])) return [];
  const steps: MoveTarget[] = [];
  if (open(todos[index - 1])) steps.push({ id: MOVE_UP, label: "Move up" });
  if (open(todos[index + 1])) steps.push({ id: MOVE_DOWN, label: "Move down" });
  return steps;
}

interface TodoDndColumnProps {
  column: TodoColumnSpec;
  today: string;
  habits: Habit[];
  /** Every column, used to build each card's "Move to..." choices. */
  allTargets: readonly MoveTarget[];
  onMoveTo: (todo: Todo, targetId: string) => void;
  onEdit: (todo: Todo) => void;
  /** When set, the column shows an "Add a todo" button that calls this (Week view day picker). */
  onPick?: (columnId: string) => void;
}

/**
 * TodoDndColumn — one column (status, day or the Unscheduled row) that cards
 * can be dropped into. It lights up while a dragged card is anywhere over it
 * (on the column or on one of its cards), so it is clear where the card will land.
 */
export function TodoDndColumn({ column, today, habits, allTargets, onMoveTo, onEdit, onPick }: TodoDndColumnProps) {
  // `useDroppable` already reports the drag state, without re-rendering on every pointer move.
  const { setNodeRef, over, active } = useDroppable({ id: columnDropId(column.id), data: { columnId: column.id } });
  const nodeRef = useRef<HTMLElement | null>(null);
  const ref = useCallback(
    (node: HTMLElement | null) => {
      nodeRef.current = node;
      setNodeRef(node);
    },
    [setNodeRef],
  );
  // Today can sit off-screen in the scrolling Week row: bring it into view (no animation).
  const isToday = Boolean(column.current);
  useEffect(() => {
    if (isToday) nodeRef.current?.scrollIntoView({ inline: "start", block: "nearest", behavior: "auto" });
  }, [isToday]);
  const isTarget = Boolean(active) && over?.data.current?.columnId === column.id;
  const headingId = `todo-column-${column.id}`;
  const targets = allTargets.filter((target) => target.id !== column.id);
  const upcoming = column.upcoming ?? [];
  const className = [styles.column, isTarget ? styles.over : "", column.current ? styles.current : "", column.wide ? styles.wide : ""]
    .filter(Boolean)
    .join(" ");
  const name = column.label ?? column.title;

  return (
    <section
      ref={ref}
      className={className}
      aria-labelledby={headingId}
      aria-current={column.current ? "date" : undefined}
    >
      <header className={styles.header}>
        <h2 id={headingId} className={styles.title}>
          {column.title}
          {column.caption ? <span className={styles.caption}> {column.caption}</span> : null}
        </h2>
        {column.current ? <span className={styles.todayBadge}>Today</span> : null}
        <span className={styles.count} aria-label={`${column.todos.length + upcoming.length} todos`}>
          {column.todos.length + upcoming.length}
        </span>
      </header>
      {/* The wide Unscheduled row wraps into a grid, so its cards shift into neighbouring grid slots. */}
      <SortableContext
        id={column.id}
        items={column.todos.map((todo) => todo.id)}
        strategy={column.wide ? rectSortingStrategy : verticalListSortingStrategy}
      >
        <ul className={styles.cards}>
          {column.todos.map((todo, index) => (
            <TodoCard
              key={todo.id}
              todo={todo}
              columnId={column.id}
              today={today}
              habits={habits}
              targets={[...stepTargets(column.todos, index), ...targets]}
              onMoveTo={(targetId) => onMoveTo(todo, targetId)}
              onEdit={onEdit}
            />
          ))}
        </ul>
      </SortableContext>
      {upcoming.length > 0 ? (
        <ul className={styles.cards} aria-label={`Repeats on ${name}`}>
          {upcoming.map((todo) => (
            <li key={todo.id}>
              <button type="button" className={styles.upcoming} onClick={() => onEdit(todo)}>
                <Repeat aria-hidden="true" size={14} strokeWidth={1.75} />
                <span className={styles.upcomingTitle}>{todo.title}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {column.todos.length === 0 && upcoming.length === 0 && !onPick ? (
        <p className={styles.empty}>{column.emptyText ?? "Drop a todo here"}</p>
      ) : null}
      {onPick ? (
        <button type="button" className={styles.pick} onClick={() => onPick(column.id)} aria-label={`Add a todo to ${name}`}>
          <Plus aria-hidden="true" size={14} strokeWidth={2} />
          Add a todo
        </button>
      ) : null}
    </section>
  );
}
