"use client";

import { useStoreContext } from "@/components/StoreProvider";
import { groupForBoard } from "@/features/todos";
import type { Habit, Todo, TodoStatus } from "@/lib/types";

import { TodoDndColumns } from "../dnd/TodoDndColumns";
import { STATUS_LABELS } from "../todos/todo-labels";

const STATUSES: readonly TodoStatus[] = ["todo", "doing", "done"];

interface TodoBoardProps {
  todos: Todo[];
  today: string;
  habits: Habit[];
  onEdit: (todo: Todo) => void;
}

/**
 * TodoBoard — the Board tab: To do, Doing and Done columns. Dragging a card
 * (or using "Move to...") changes its status; moving into Done completes it.
 * Done is always newest completion first, so it cannot be reordered by hand.
 * Loaded on demand by TodosView so the drag-and-drop code is only downloaded
 * when this tab is opened.
 */
export function TodoBoard({ todos, today, habits, onEdit }: TodoBoardProps) {
  const { placeTodo } = useStoreContext();
  const groups = groupForBoard(todos);
  const columns = STATUSES.map((status) => ({ id: status, title: STATUS_LABELS[status], todos: groups[status] }));

  return (
    <TodoDndColumns
      label="Todo board"
      layout="board"
      columns={columns}
      today={today}
      habits={habits}
      onEdit={onEdit}
      onMove={(todo, drop) =>
        placeTodo(todo.id, drop.changedColumn ? { status: drop.columnId as TodoStatus } : null, drop.orderedIds)
      }
    />
  );
}
