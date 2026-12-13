"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Pencil } from "lucide-react";
import type { CSSProperties } from "react";

import { IconButton } from "@/components/ui";
import { isPendingTodo } from "@/features/todos";
import type { Habit, Todo } from "@/lib/types";

import { TodoMeta } from "../todos/TodoMeta";
import styles from "./TodoCard.module.css";
import { MoveMenu, type MoveTarget } from "./MoveMenu";

interface TodoCardProps {
  todo: Todo;
  columnId: string;
  today: string;
  habits: Habit[];
  /** Other columns this card can be moved to with the "Move to..." menu. */
  targets: readonly MoveTarget[];
  onMoveTo: (targetId: string) => void;
  onEdit: (todo: Todo) => void;
}

/**
 * TodoCard — one draggable todo on the Board or Week view. Drag it by the grip
 * (mouse, touch, or keyboard: focus the grip, press Space, use the arrow keys,
 * Space again to drop) or use "Move to..." instead of dragging.
 */
export function TodoCard({ todo, columnId, today, habits, targets, onMoveTo, onEdit }: TodoCardProps) {
  const pending = isPendingTodo(todo);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: todo.id,
    data: { columnId },
    disabled: pending,
  });

  // dnd-kit tells us where the card is while it is dragged; we pass that to the
  // CSS module as variables (the only inline styles we allow).
  const dragStyle = {
    "--drag-transform": CSS.Transform.toString(transform) ?? "none",
    "--drag-transition": transition ?? "none",
  } as CSSProperties;

  const className = [styles.card, isDragging ? styles.dragging : "", todo.status === "done" ? styles.done : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <li ref={setNodeRef} className={className} style={dragStyle} aria-busy={pending || undefined} data-todo-id={todo.id}>
      <button
        ref={setActivatorNodeRef}
        type="button"
        className={styles.handle}
        aria-label={`Drag "${todo.title}"`}
        disabled={pending}
        {...attributes}
        {...listeners}
      >
        <GripVertical aria-hidden="true" size={16} strokeWidth={1.75} />
      </button>
      <div className={styles.body}>
        <span className={styles.title}>{todo.title}</span>
        <TodoMeta todo={todo} today={today} habits={habits} />
        <div className={styles.actions}>
          <MoveMenu title={todo.title} targets={targets} onSelect={onMoveTo} disabled={pending} />
          <IconButton aria-label={`Edit "${todo.title}"`} icon={<Pencil />} disabled={pending} onClick={() => onEdit(todo)} />
        </div>
      </div>
    </li>
  );
}
