"use client";

import {
  defaultDropAnimation,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useMemo, useRef, useState } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import { orderWithMoved } from "@/features/todos";
import { useMotionReduced } from "@/lib/hooks/useMotionReduced";
import type { Habit, Todo } from "@/lib/types";

import { dragAnnouncements, overOf, SCREEN_READER_INSTRUCTIONS } from "./drag-announcements";
import { MOUSE_ACTIVATION, pointerFirstCollision, TOUCH_ACTIVATION } from "./drag-config";
import { resolveDrop } from "./drop-target";
import { TodoCardPreview } from "./TodoCard";
import { columnDropId, MOVE_DOWN, MOVE_UP, TodoDndColumn, type TodoColumnSpec } from "./TodoDndColumn";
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
  /** An extra full-width drop column under the grid (the Week view's Unscheduled row). */
  footer?: TodoColumnSpec;
  /** When set, each grid column gets an "Add todo" button that calls this with its id. */
  onPick?: (columnId: string) => void;
}

const nameOf = (column: TodoColumnSpec | undefined) => column?.label ?? column?.title ?? "";

/**
 * TodoDndColumns — the drag-and-drop area shared by the Board and Week views.
 * Works with a mouse, touch and the keyboard, and tells screen-reader users
 * what is happening while a card is being moved.
 *
 * While dragging, a floating copy of the card (the DragOverlay) follows the
 * pointer and a faded placeholder stays in the old spot, so the card never
 * jumps back while you hover over another column.
 */
export function TodoDndColumns({ label, columns: grid, today, habits, onMove, onEdit, layout, footer, onPick }: TodoDndColumnsProps) {
  const { showToast } = useStoreContext();
  const rootRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overColumnId, setOverColumnId] = useState<string | null>(null);
  // Whether the last drop landed in its own column (so the overlay glides into place).
  const [glide, setGlide] = useState(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: MOUSE_ACTIVATION }),
    useSensor(TouchSensor, { activationConstraint: TOUCH_ACTIVATION }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const columns = useMemo(() => (footer ? [...grid, footer] : grid), [grid, footer]);

  const todoById = useMemo(() => new Map(columns.flatMap((column) => column.todos.map((todo) => [todo.id, todo]))), [columns]);
  const titleOf = (id: string | number) => todoById.get(String(id))?.title ?? "todo";
  const columnTitle = (columnId: string) => nameOf(columns.find((column) => column.id === columnId));
  const targets = useMemo(() => columns.map((column) => ({ id: column.id, label: nameOf(column) })), [columns]);
  const announcements = dragAnnouncements(titleOf, columnTitle);

  const columnOf = (todo: Todo) => columns.find((column) => column.todos.some((item) => item.id === todo.id))?.id;

  const endDrag = () => {
    setActiveId(null);
    setOverColumnId(null);
  };
  const onDragStart = ({ active }: DragStartEvent) => {
    setGlide(false);
    setActiveId(String(active.id));
  };
  const onDragOver = ({ over }: DragOverEvent) => setOverColumnId(overOf(over)?.columnId ?? null);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const todo = todoById.get(String(active.id));
    const drop = resolveDrop(columns, String(active.id), overOf(over));
    // Chosen before the drag state is cleared, so the overlay still knows how to land.
    setGlide(Boolean(todo && drop && columnOf(todo) === drop.columnId));
    endDrag();
    if (todo && drop) {
      void onMove(todo, { columnId: drop.columnId, orderedIds: drop.orderedIds, changedColumn: columnOf(todo) !== drop.columnId });
    }
  };

  // The "Move to..." menu puts the todo at the bottom of the chosen column, or
  // one place up/down within its own column for the step choices.
  const onMoveTo = async (todo: Todo, targetId: string) => {
    const step = targetId === MOVE_UP ? -1 : targetId === MOVE_DOWN ? 1 : 0;
    const columnId = step ? columnOf(todo) : targetId;
    const target = columns.find((column) => column.id === columnId);
    if (!target) return;
    const ids = target.todos.map((item) => item.id);
    const orderedIds = orderWithMoved(ids, todo.id, step ? ids.indexOf(todo.id) + step : ids.length);
    const saving = onMove(todo, { columnId: target.id, orderedIds, changedColumn: columnOf(todo) !== target.id });
    focusMoveButton(todo.id);
    const ok = await saving;
    if (ok && !step) showToast(`Moved to ${nameOf(target)}`, todo.title);
  };

  // A card that changes column is re-mounted, so its "Move to..." button (which
  // had focus) disappears. Once the screen has updated, put focus back on the
  // moved card's button so keyboard and screen-reader users don't lose their place.
  const focusMoveButton = (todoId: string) => {
    requestAnimationFrame(() => {
      rootRef.current
        ?.querySelector<HTMLButtonElement>(`[data-todo-id="${todoId}"] [aria-haspopup="menu"]`)
        ?.focus();
    });
  };

  const activeTodo = activeId ? todoById.get(activeId) : undefined;
  // Dropping into the same column glides the copy into its new slot. Dropping
  // into another column skips that glide: the card is re-drawn in its new
  // column straight away, instead of visibly flying back to where it started.
  // While dragging this follows the hovered column; on drop, the choice saved
  // in onDragEnd is used, because the drag state has been cleared by then.
  const sameColumn = activeTodo ? overColumnId === columnOf(activeTodo) : glide;
  // With reduced motion the copy neither glides on drop nor eases between keyboard steps.
  const reduceMotion = useMotionReduced();

  const renderColumn = (column: TodoColumnSpec, pick?: (columnId: string) => void) => (
    <TodoDndColumn
      key={columnDropId(column.id)}
      column={column}
      today={today}
      habits={habits}
      allTargets={targets}
      onMoveTo={(todo, targetId) => void onMoveTo(todo, targetId)}
      onEdit={onEdit}
      onPick={pick}
    />
  );

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerFirstCollision}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={endDrag}
      accessibility={{ announcements, screenReaderInstructions: SCREEN_READER_INSTRUCTIONS }}
    >
      <div ref={rootRef} className={styles.root} role="group" aria-label={label}>
        <div className={layout === "week" ? styles.week : styles.board}>{grid.map((column) => renderColumn(column, onPick))}</div>
        {footer ? renderColumn(footer) : null}
      </div>
      <DragOverlay
        dropAnimation={sameColumn && !reduceMotion ? defaultDropAnimation : null}
        transition={reduceMotion ? "none" : undefined}
      >
        {activeTodo ? <TodoCardPreview todo={activeTodo} today={today} habits={habits} /> : null}
      </DragOverlay>
    </DndContext>
  );
}
