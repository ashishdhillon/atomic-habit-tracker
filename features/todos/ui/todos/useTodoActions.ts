"use client";

import { useCallback } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import { skipOccurrence } from "@/features/todos";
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

  /**
   * "Delete only this one" for a repeating todo: skip to its next day and keep
   * the series. When there is no next day left, the todo is deleted instead.
   */
  const removeOccurrence = useCallback(
    (todo: Todo) => {
      const patch = skipOccurrence(todo);
      return patch ? updateTodo(todo.id, patch) : deleteTodo(todo.id);
    },
    [updateTodo, deleteTodo],
  );

  /** "Delete this and all future": removes the open todo; finished days stay in history. */
  const removeSeries = useCallback((todo: Todo) => deleteTodo(todo.id), [deleteTodo]);

  return { toggleDone, toggleFavorite, remove, removeOccurrence, removeSeries };
}
