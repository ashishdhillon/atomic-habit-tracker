"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Pencil } from "lucide-react";
import type { CSSProperties, KeyboardEvent, MouseEvent, TouchEvent } from "react";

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

/** Presses on these start their own action (edit, menu), never a drag. */
const CONTROL_SELECTOR = "button, a, input, select, textarea, [role='menu'], [role='menuitem']";

/**
 * Wrap a dnd-kit pointer listener so a press on one of the card's buttons
 * (other than the grip) is left to that button instead of starting a drag.
 */
function fromCardBody<E extends MouseEvent | TouchEvent>(handler: ((event: E) => void) | undefined, grip: string) {
  if (!handler) return undefined;
  return (event: E) => {
    const control = (event.target as Element).closest(CONTROL_SELECTOR);
    if (control && control.getAttribute("data-grip") !== grip) return;
    handler(event);
  };
}

/**
 * TodoCard — one draggable todo on the Board or Week view. Press anywhere on
 * the card and move it to drag (mouse straight away, touch after a short
 * hold so the page can still scroll). Keyboard users focus the grip, press
 * Space, use the arrow keys and Space again to drop, or use "Move to..."
 * instead of dragging. While dragging, the card stays in place as a faded
 * placeholder and a floating copy (TodoCardPreview) follows the pointer.
 */
export function TodoCard({ todo, columnId, today, habits, targets, onMoveTo, onEdit }: TodoCardProps) {
  const pending = isPendingTodo(todo);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: todo.id,
    data: { columnId },
    disabled: pending,
  });
  const { onKeyDown, onMouseDown, onTouchStart } = (listeners ?? {}) as {
    onKeyDown?: (event: KeyboardEvent) => void;
    onMouseDown?: (event: MouseEvent) => void;
    onTouchStart?: (event: TouchEvent) => void;
  };

  // dnd-kit tells us where the card should slide to while others are dragged;
  // we pass that to the CSS module as variables (the only inline styles we allow).
  const dragStyle = {
    "--drag-transform": CSS.Translate.toString(transform) ?? "none",
    "--drag-transition": transition ?? "none",
  } as CSSProperties;

  const className = [styles.card, styles.draggable, isDragging ? styles.placeholder : "", todo.status === "done" ? styles.done : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <li
      ref={setNodeRef}
      className={className}
      style={dragStyle}
      aria-busy={pending || undefined}
      data-todo-id={todo.id}
      onMouseDown={pending ? undefined : fromCardBody(onMouseDown, todo.id)}
      onTouchStart={pending ? undefined : fromCardBody(onTouchStart, todo.id)}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        className={styles.handle}
        aria-label={`Drag "${todo.title}"`}
        disabled={pending}
        data-grip={todo.id}
        {...attributes}
        onKeyDown={onKeyDown}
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

/**
 * TodoCardPreview — the floating copy of a card that follows the pointer
 * while it is dragged (rendered in dnd-kit's DragOverlay). Display only.
 */
export function TodoCardPreview({ todo, today, habits }: { todo: Todo; today: string; habits: Habit[] }) {
  return (
    <div className={[styles.card, styles.lifted].join(" ")} aria-hidden="true">
      <span className={styles.handle}>
        <GripVertical size={16} strokeWidth={1.75} />
      </span>
      <div className={styles.body}>
        <span className={styles.title}>{todo.title}</span>
        <TodoMeta todo={todo} today={today} habits={habits} />
      </div>
    </div>
  );
}
