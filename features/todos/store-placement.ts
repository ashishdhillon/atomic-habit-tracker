"use client";

/**
 * Placing a todo on the Board or Week view (a drag or "Move to..."). The whole
 * target column is renumbered 0, 1, 2... in its new display order, so cards
 * never share a position. The screen updates first; then the status/date
 * change (if the card changed column) is saved, followed by the new order.
 * If saving fails, the cards go back to where they were.
 */

import { useCallback, type MutableRefObject } from "react";

import { clientLogger } from "@/lib/logger-client";
import type { ShowToast } from "@/lib/store/optimistic";
import type { Todo, TodoMove } from "@/lib/types";

import { reorderTodosAction } from "./actions";
import { applyTodoOrder } from "./model/todo-positions";

export function useTodoPlacement(options: {
  todosRef: MutableRefObject<Todo[]>;
  setTodos: (update: (current: Todo[]) => Todo[]) => void;
  moveTodo: (id: string, move: TodoMove) => Promise<boolean>;
  showToast: ShowToast;
}) {
  const { todosRef, setTodos, moveTodo, showToast } = options;

  return useCallback(
    async (id: string, move: TodoMove | null, orderedIds: string[]) => {
      // Remember the old numbers so a failed save can put the cards back.
      const before = new Map(
        todosRef.current.filter((todo) => orderedIds.includes(todo.id)).map((todo) => [todo.id, todo.position]),
      );
      const restore = (keep?: string) =>
        setTodos((current) =>
          current.map((todo) => {
            const position = before.get(todo.id);
            return position === undefined || todo.id === keep ? todo : { ...todo, position };
          }),
        );

      setTodos((current) => applyTodoOrder(current, orderedIds));
      if (move) {
        const moved = await moveTodo(id, { ...move, position: orderedIds.indexOf(id) });
        if (!moved) {
          restore();
          return false;
        }
        // The server's copy of the moved todo may carry an older numbering; keep the new order.
        setTodos((current) => applyTodoOrder(current, orderedIds));
      }

      try {
        await reorderTodosAction(orderedIds);
        clientLogger.info("Reordered todos", { event: "store.todo.reorder", count: orderedIds.length });
        return true;
      } catch (error) {
        clientLogger.error("Todo reorder failed", { event: "store.todo.reorder_failed", error });
        showToast("Couldn't save the order", "Please try again in a moment.");
        // A completed column move stays; only the numbering of the others is undone.
        restore(move ? id : undefined);
        return Boolean(move);
      }
    },
    [moveTodo, setTodos, showToast, todosRef],
  );
}
