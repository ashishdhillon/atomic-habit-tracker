"use client";

/**
 * Todos slice of the client store: the user's todos plus their optimistic
 * mutations (create, update, move, complete, reopen, delete). Composed into
 * the app-wide `StoreState` by `useStore` in `lib/store`.
 *
 * Every write follows the shared `optimistic()` recipe: change the screen
 * now, call the server, then either swap in the server's record or undo the
 * change and show a toast explaining why (a full cap, a missing todo, ...).
 * The caps are also checked here first, so an obviously refused "Add" never
 * reaches the server. The server stays the authority.
 */

import { useCallback, useMemo, useRef, useState } from "react";

import { todayKey } from "@/lib/helpers";
import { clientLogger } from "@/lib/logger-client";
import { changedFields, optimistic, type ShowToast } from "@/lib/store/optimistic";
import type { StoreSnapshot, StoreState, Todo, TodoDraft, TodoMove, TodoPatch } from "@/lib/types";

import {
  completeTodoAction,
  createTodoAction,
  deleteTodoAction,
  moveTodoAction,
  reopenTodoAction,
  updateTodoAction,
} from "./actions";
import { capReason, countOpenTodos, isOpenStatus } from "./model/todo-caps";
import {
  TEMP_TODO_PREFIX,
  applyTodoMove,
  applyTodoPatch,
  nextPosition,
  reconcileTodos,
  reinsertTodo,
  restoreTodo,
  todoFromDraft,
} from "./model/todo-local";
import { todoRefusalMessage } from "./model/todo-refusals";
import { useOlderDoneTodos } from "./store-older-done";
import { useTodoPlacement } from "./store-placement";

export type TodosSlice = Pick<
  StoreState,
  | "todos"
  | "olderTodoIdentityCounts"
  | "todoHistoryStart"
  | "hasMoreDoneTodos"
  | "loadingOlderDoneTodos"
  | "loadOlderDone"
  | "createTodo"
  | "updateTodo"
  | "moveTodo"
  | "placeTodo"
  | "completeTodo"
  | "reopenTodo"
  | "deleteTodo"
> & {
  /** Drop a todo from the list without a server call (the server already removed it). */
  forgetTodo: (id: string) => void;
};

/** Any `{ ok: false, reason }` answer from a todo action. */
type Refusal = { ok: false; reason: string };
const isRefusal = (result: { ok: boolean }): result is Refusal => !result.ok;

let tempCounter = 0;

export function useTodosSlice(
  snapshot: Pick<StoreSnapshot, "todos" | "olderTodoIdentityCounts" | "todoHistoryStart" | "hasOlderDoneTodos">,
  showToast: ShowToast,
): TodosSlice {
  const [todos, setTodosState] = useState<Todo[]>(snapshot.todos ?? []);
  // Summaries of older history from the server; they never change on the client.
  const [olderTodoIdentityCounts] = useState<Record<string, number>>(snapshot.olderTodoIdentityCounts ?? {});
  const [todoHistoryStart] = useState<string | null>(snapshot.todoHistoryStart ?? null);
  // A synchronous mirror of `todos`, so cap checks and rollbacks always see
  // the latest list even when several changes happen before React re-renders.
  const todosRef = useRef<Todo[]>(todos);

  const setTodos = useCallback((update: (current: Todo[]) => Todo[]) => {
    todosRef.current = update(todosRef.current);
    setTodosState(todosRef.current);
  }, []);

  // "Load older": done todos from before the loaded 30 days, fetched on request.
  const { hasMoreDoneTodos, loadingOlderDoneTodos, loadOlderDone } = useOlderDoneTodos({
    historyStart: todoHistoryStart,
    initiallyHasMore: snapshot.hasOlderDoneTodos ?? false,
    setTodos,
    showToast,
  });

  /** Refuse early (no server call) when a cap is already full; returns true when blocked. */
  const blockedByCap = useCallback(
    (adding: { open: boolean; recurring: boolean }, toastTitle: string) => {
      const reason = capReason(countOpenTodos(todosRef.current), adding);
      if (!reason) return false;
      clientLogger.info("Todo change blocked by cap", { event: "store.todo.cap_blocked", reason });
      showToast(toastTitle, todoRefusalMessage(reason));
      return true;
    },
    [showToast],
  );

  /** Explain a server refusal with a friendly message. */
  const refused = useCallback(
    (toastTitle: string, event: string) => (result: { ok: boolean }) => {
      if (!isRefusal(result)) return;
      clientLogger.warn("Todo change refused", { event, reason: result.reason });
      showToast(toastTitle, todoRefusalMessage(result.reason));
    },
    [showToast],
  );

  /**
   * Optimistically replace one todo, then reconcile with the server's answer
   * (including a recurring successor added or removed). Shared by update,
   * move, complete and reopen.
   */
  const changeTodo = useCallback(
    async <R extends { ok: true; todo: Todo; next?: Todo | null; removedNextId?: string | null } | Refusal>(
      id: string,
      change: (todo: Todo) => Todo,
      action: () => Promise<R>,
      log: { info: string; event: string; toast: string; context?: Record<string, unknown> },
    ) => {
      const previous = todosRef.current.find((todo) => todo.id === id);
      if (!previous) {
        showToast(log.toast, todoRefusalMessage("not_found"));
        return false;
      }
      const result = await optimistic<R>({
        apply: () => {
          setTodos((current) => current.map((todo) => (todo.id === id ? change(todo) : todo)));
          clientLogger.info(log.info, { event: log.event, todoId: id, ...log.context });
          return () => setTodos((current) => restoreTodo(current, previous));
        },
        action,
        isRefused: (answer) => !answer.ok,
        onRefused: refused(log.toast, `${log.event}_refused`),
        onSuccess: (answer) => {
          if (!answer.ok) return;
          setTodos((current) => reconcileTodos(current, id, answer.todo, answer));
        },
        failure: { log: `${log.info} failed`, event: `${log.event}_failed`, context: { todoId: id }, toast: log.toast },
        showToast,
      });
      return result?.ok === true;
    },
    [refused, setTodos, showToast],
  );

  /** Add a todo instantly under a temporary id, then swap in the saved one. */
  const createTodo = useCallback(
    async (draft: TodoDraft) => {
      const toast = "Couldn't add todo";
      if (blockedByCap({ open: true, recurring: draft.recurrence != null }, toast)) return false;
      tempCounter += 1;
      const tempId = `${TEMP_TODO_PREFIX}${Date.now()}-${tempCounter}`;
      const result = await optimistic({
        apply: () => {
          setTodos((current) => {
            const standIn = todoFromDraft(draft, tempId, new Date().toISOString(), nextPosition(current, draft.status ?? "todo"));
            return [...current, standIn];
          });
          clientLogger.info("Creating todo", { event: "store.todo.create", recurring: draft.recurrence != null });
          return () => setTodos((current) => current.filter((todo) => todo.id !== tempId));
        },
        action: () => createTodoAction(draft),
        isRefused: (answer) => !answer.ok,
        onRefused: refused(toast, "store.todo.create_refused"),
        onSuccess: (answer) => {
          if (answer.ok) setTodos((current) => reconcileTodos(current, tempId, answer.todo));
        },
        failure: { log: "Todo create failed", event: "store.todo.create_failed", toast },
        showToast,
      });
      return result?.ok === true;
    },
    [blockedByCap, refused, setTodos, showToast],
  );

  const updateTodo = useCallback(
    async (id: string, patch: TodoPatch) => {
      const toast = "Couldn't save todo";
      const existing = todosRef.current.find((todo) => todo.id === id);
      // Turning an open, non-repeating todo into a repeating one uses a recurring slot.
      const addsRecurring = Boolean(existing && isOpenStatus(existing.status) && !existing.recurrence && patch.recurrence);
      if (addsRecurring && blockedByCap({ open: false, recurring: true }, toast)) return false;
      return changeTodo(id, (todo) => applyTodoPatch(todo, patch), () => updateTodoAction(id, patch), {
        info: "Updating todo",
        event: "store.todo.update",
        toast,
        context: { fields: changedFields(patch) },
      });
    },
    [blockedByCap, changeTodo],
  );

  const moveTodo = useCallback(
    async (id: string, move: TodoMove) => {
      const toast = "Couldn't move todo";
      const existing = todosRef.current.find((todo) => todo.id === id);
      // Moving a done todo back to To do / Doing reopens it, which needs a free open slot.
      const reopens = Boolean(existing && !isOpenStatus(existing.status) && move.status && isOpenStatus(move.status));
      if (reopens && blockedByCap({ open: true, recurring: existing?.recurrence != null }, toast)) return false;
      const today = todayKey();
      return changeTodo(id, (todo) => applyTodoMove(todo, move, today), () => moveTodoAction(id, move, today), {
        info: "Moving todo",
        event: "store.todo.move",
        toast,
        context: { status: move.status },
      });
    },
    [blockedByCap, changeTodo],
  );

  const placeTodo = useTodoPlacement({ todosRef, setTodos, moveTodo, showToast });

  const completeTodo = useCallback(
    (id: string) => {
      const today = todayKey();
      return changeTodo(id, (todo) => applyTodoMove(todo, { status: "done" }, today), () => completeTodoAction(id, today), {
        info: "Completing todo",
        event: "store.todo.complete",
        toast: "Couldn't complete todo",
      });
    },
    [changeTodo],
  );

  const reopenTodo = useCallback(
    async (id: string, status: "todo" | "doing" = "todo") => {
      const toast = "Couldn't reopen todo";
      const existing = todosRef.current.find((todo) => todo.id === id);
      const wasDone = Boolean(existing && !isOpenStatus(existing.status));
      if (wasDone && blockedByCap({ open: true, recurring: existing?.recurrence != null }, toast)) return false;
      const today = todayKey();
      return changeTodo(id, (todo) => applyTodoMove(todo, { status }, today), () => reopenTodoAction(id, status), {
        info: "Reopening todo",
        event: "store.todo.reopen",
        toast,
      });
    },
    [blockedByCap, changeTodo],
  );

  /** Remove a todo instantly; put it back in the same place if the server refuses. */
  const deleteTodo = useCallback(
    async (id: string) => {
      const toast = "Couldn't delete todo";
      const index = todosRef.current.findIndex((todo) => todo.id === id);
      if (index === -1) return false;
      const previous = todosRef.current[index];
      const result = await optimistic({
        apply: () => {
          setTodos((current) => current.filter((todo) => todo.id !== id));
          clientLogger.info("Deleting todo", { event: "store.todo.delete", todoId: id });
          return () => setTodos((current) => reinsertTodo(current, previous, index));
        },
        action: () => deleteTodoAction(id),
        isRefused: (answer) => !answer.ok,
        onRefused: refused(toast, "store.todo.delete_refused"),
        failure: { log: "Todo delete failed", event: "store.todo.delete_failed", context: { todoId: id }, toast },
        showToast,
      });
      return result?.ok === true;
    },
    [refused, setTodos, showToast],
  );

  // Used when a recurring todo is turned into a habit: the habit action deletes it on the server.
  const forgetTodo = useCallback(
    (id: string) => setTodos((current) => current.filter((todo) => todo.id !== id)),
    [setTodos],
  );

  return useMemo(
    () => ({
      todos,
      olderTodoIdentityCounts,
      todoHistoryStart,
      hasMoreDoneTodos,
      loadingOlderDoneTodos,
      loadOlderDone,
      createTodo,
      updateTodo,
      moveTodo,
      placeTodo,
      completeTodo,
      reopenTodo,
      deleteTodo,
      forgetTodo,
    }),
    [
      todos,
      olderTodoIdentityCounts,
      todoHistoryStart,
      hasMoreDoneTodos,
      loadingOlderDoneTodos,
      loadOlderDone,
      createTodo,
      updateTodo,
      moveTodo,
      placeTodo,
      completeTodo,
      reopenTodo,
      deleteTodo,
      forgetTodo,
    ],
  );
}
