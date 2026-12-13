"use client";

import {
  closestCorners,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useMemo } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import { orderWithMoved } from "@/features/todos";
import type { Habit, Todo } from "@/lib/types";

import { resolveDrop, type DropOver } from "./drop-target";
import { columnDropId, TodoDndColumn, type TodoColumnSpec } from "./TodoDndColumn";
import styles from "./TodoDndColumns.module.css";

interface TodoDndColumnsProps {
  /** Accessible name for the whole area, e.g. "Todo board". */
  label: string;
  columns: TodoColumnSpec[];
  today: string;
  habits: Habit[];
  /**
   * Save a move: the target column, its todo ids in their new order, and
   * whether the card left its old column. Resolves true when it was saved.
   */
  onMove: (todo: Todo, drop: { columnId: string; orderedIds: string[]; changedColumn: boolean }) => Promise<boolean>;
  onEdit: (todo: Todo) => void;
  layout: "board" | "week";
}

const nameOf = (column: TodoColumnSpec | undefined) => column?.label ?? column?.title ?? "";

const SCREEN_READER_INSTRUCTIONS = {
  draggable:
    "To pick up a todo, press Space or Enter. Use the arrow keys to move it between columns, " +
    "press Space or Enter again to drop it, or Escape to cancel. You can also use the Move to menu.",
};

/**
 * TodoDndColumns — the drag-and-drop area shared by the Board and Week views.
 * Works with a mouse, touch and the keyboard, and tells screen-reader users
 * what is happening while a card is being moved.
 */
export function TodoDndColumns({ label, columns, today, habits, onMove, onEdit, layout }: TodoDndColumnsProps) {
  const { showToast } = useStoreContext();
  const sensors = useSensors(
    // A small distance before a drag starts, so clicks on the grip still work.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const todoById = useMemo(() => new Map(columns.flatMap((column) => column.todos.map((todo) => [todo.id, todo]))), [columns]);
  const titleOf = (id: string | number) => todoById.get(String(id))?.title ?? "todo";
  const columnTitle = (columnId: string | undefined) => nameOf(columns.find((column) => column.id === columnId));
  const targets = useMemo(() => columns.map((column) => ({ id: column.id, label: nameOf(column) })), [columns]);

  const overOf = (over: DragEndEvent["over"]): DropOver | null => {
    const columnId = over?.data.current?.columnId;
    return over && typeof columnId === "string" ? { id: String(over.id), columnId } : null;
  };

  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up "${titleOf(active.id)}".`,
    onDragOver: ({ active, over }) => {
      const target = overOf(over);
      // Over its own starting spot: keep the "Picked up" message instead.
      if (!target || target.id === String(active.id)) return undefined;
      return `"${titleOf(active.id)}" is over ${columnTitle(target.columnId)}.`;
    },
    onDragEnd: ({ active, over }) => {
      const target = overOf(over);
      return target
        ? `Dropped "${titleOf(active.id)}" in ${columnTitle(target.columnId)}.`
        : `"${titleOf(active.id)}" was dropped outside the columns.`;
    },
    onDragCancel: ({ active }) => `Moving "${titleOf(active.id)}" was cancelled.`,
  };

  const columnOf = (todo: Todo) => columns.find((column) => column.todos.some((item) => item.id === todo.id))?.id;

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const todo = todoById.get(String(active.id));
    const drop = resolveDrop(columns, String(active.id), overOf(over));
    if (todo && drop) {
      void onMove(todo, { columnId: drop.columnId, orderedIds: drop.orderedIds, changedColumn: columnOf(todo) !== drop.columnId });
    }
  };

  // The "Move to..." menu puts the todo at the bottom of the chosen column.
  const onMoveTo = async (todo: Todo, targetId: string) => {
    const target = columns.find((column) => column.id === targetId);
    if (!target) return;
    const orderedIds = orderWithMoved(
      target.todos.map((item) => item.id),
      todo.id,
      target.todos.length,
    );
    const ok = await onMove(todo, { columnId: targetId, orderedIds, changedColumn: columnOf(todo) !== targetId });
    if (ok) showToast(`Moved to ${nameOf(target)}`, todo.title);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragEnd={onDragEnd}
      accessibility={{ announcements, screenReaderInstructions: SCREEN_READER_INSTRUCTIONS }}
    >
      <div className={layout === "week" ? styles.week : styles.board} role="group" aria-label={label}>
        {columns.map((column) => (
          <TodoDndColumn
            key={columnDropId(column.id)}
            column={column}
            today={today}
            habits={habits}
            allTargets={targets}
            onMoveTo={(todo, targetId) => void onMoveTo(todo, targetId)}
            onEdit={onEdit}
          />
        ))}
      </div>
    </DndContext>
  );
}
