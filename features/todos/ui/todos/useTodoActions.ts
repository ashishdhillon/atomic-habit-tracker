"use client";

import { useCallback } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import type { Todo } from "@/lib/types";

/**
 * The everyday actions on one todo (tick it off, favourite it, delete it),
 * shared by list rows and board/week cards so they behave the same.
 */
export function useTodoActions() {
  const { completeTodo, reopenTodo, updateTodo, deleteTodo } = useStoreContext();

  /** Tick an open todo off, or reopen a done one. */
  const toggleDone = useCallback(
    (todo: Todo) => (todo.status === "done" ? reopenTodo(todo.id) : completeTodo(todo.id)),
    [completeTodo, reopenTodo],
  );

  const toggleFavorite = useCallback(
    (todo: Todo) => updateTodo(todo.id, { favorite: !todo.favorite }),
    [updateTodo],
  );

  /** Delete after the user confirms (deleting cannot be undone). */
  const remove = useCallback(
    (todo: Todo) => {
      if (!window.confirm(`Delete "${todo.title}"? This cannot be undone.`)) return Promise.resolve(false);
      return deleteTodo(todo.id);
    },
    [deleteTodo],
  );

  return { toggleDone, toggleFavorite, remove };
}
