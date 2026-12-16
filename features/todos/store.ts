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
  moveFields,
  nextPosition,
  patchFields,
  reconcileTodos,
  todoFromDraft,
  type TodoField,
} from "./model/todo-local";
import { todoRefusalMessage } from "./model/todo-refusals";
import { useTodoChanges } from "./store-changes";
import { useOlderDoneTodos } from "./store-older-done";
import { useTodoPlacement } from "./store-placement";

export type TodosSlice = Pick<
  StoreState,
  | "todos"
  | "todoSaving"
  | "olderTodoIdentityCounts"
  | "todoHistoryStart"
  | "hasMoreDoneTodos"
  | "loadingOlderDoneTodos"
  | "loadOlderDone"
  | "doneHistory"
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
/** Completing or reopening owns the status and the completion day only. */
const STATUS_FIELDS: readonly TodoField[] = ["status", "completedOn"];

const NO_DONE_HISTORY = { months: [], cleanupPending: false };

let tempCounter = 0;

export function useTodosSlice(
  snapshot: Pick<StoreSnapshot, "todos" | "olderTodoIdentityCounts" | "todoHistoryStart" | "hasOlderDoneTodos" | "doneHistory">,
  showToast: ShowToast,
): TodosSlice {
  const [todos, setTodosState] = useState<Todo[]>(snapshot.todos ?? []);
  // Where the loaded done history starts (todos done earlier load on request).
  const [todoHistoryStart] = useState<string | null>(snapshot.todoHistoryStart ?? null);
  // Summarised history older than the retention window (read-only).
  const [doneHistory] = useState(snapshot.doneHistory ?? NO_DONE_HISTORY);
  // A synchronous mirror of `todos`, so cap checks and rollbacks always see
  // the latest list even when several changes happen before React re-renders.
  const todosRef = useRef<Todo[]>(todos);

  const setTodos = useCallback((update: (current: Todo[]) => Todo[]) => {
    todosRef.current = update(todosRef.current);
    setTodosState(todosRef.current);
  }, []);

  // "Load older": done todos from before the loaded 30 days, fetched on request.
  const { hasMoreDoneTodos, loadingOlderDoneTodos, loadOlderDone, olderTodoIdentityCounts } = useOlderDoneTodos({
    historyStart: todoHistoryStart,
    initiallyHasMore: snapshot.hasOlderDoneTodos ?? false,
    initialIdentityCounts: snapshot.olderTodoIdentityCounts ?? {},
    todosRef,
    setTodos,
    showToast,
  });

  /**
   * Refuse early (no server call) when a cap is already full; returns true when blocked.
   * When reopening a recurring todo, pass its id as `reopeningId`: the server
   * deletes that todo's still-open next occurrence, so that copy frees a slot
   * and must not be counted.
   */
  const blockedByCap = useCallback(
    (adding: { open: boolean; recurring: boolean }, toastTitle: string, reopeningId?: string) => {
      const counted = reopeningId
        ? todosRef.current.filter((todo) => !(todo.generatedFromId === reopeningId && isOpenStatus(todo.status)))
        : todosRef.current;
      const reason = capReason(countOpenTodos(counted), adding);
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
   * move, complete and reopen; changes to one todo are queued (see store-changes).
   */
  // Last server-saved positions while a drag is saving; shared so a failed delete restores the saved place.
  const savedPositions = useRef(new Map<string, number>());
  const { change: changeTodo, remove: removeTodo, hold: holdTodo, saving: todoSaving } = useTodoChanges({
    todosRef,
    setTodos,
    showToast,
    refused,
    savedPositions,
  });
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
        // The same request id on every retry of this draft lets the server spot a repeat.
        action: () => createTodoAction({ ...draft, requestId: draft.requestId ?? crypto.randomUUID() }),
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
      return changeTodo(id, (todo) => applyTodoPatch(todo, patch), patchFields(patch), () => updateTodoAction(id, patch), {
        info: "Updating todo",
        event: "store.todo.update",
        toast,
        context: { fields: changedFields(patch) },
      });
    },
    [blockedByCap, changeTodo],
  );

  /** `held`: the Board/Week placement queue already holds this todo's turn. */
  const moveTodo = useCallback(
    async (id: string, move: TodoMove, held = false) => {
      const toast = "Couldn't move todo";
      const existing = todosRef.current.find((todo) => todo.id === id);
      // Moving a done todo back to To do / Doing reopens it, which needs a free open slot.
      const reopens = Boolean(existing && !isOpenStatus(existing.status) && move.status && isOpenStatus(move.status));
      if (reopens && blockedByCap({ open: true, recurring: existing?.recurrence != null }, toast, id)) return false;
      const today = todayKey();
      return changeTodo(id, (todo) => applyTodoMove(todo, move, today), moveFields(move), () => moveTodoAction(id, move, today), {
        info: "Moving todo",
        event: "store.todo.move",
        toast,
        context: { status: move.status },
      }, held);
    },
    [blockedByCap, changeTodo],
  );

  const placeTodo = useTodoPlacement({ todosRef, setTodos, moveTodo, holdTodo, showToast, savedPositions });

  const completeTodo = useCallback(
    (id: string) => {
      const today = todayKey();
      return changeTodo(id, (todo) => applyTodoMove(todo, { status: "done" }, today), STATUS_FIELDS, () => completeTodoAction(id, today), {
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
      if (wasDone && blockedByCap({ open: true, recurring: existing?.recurrence != null }, toast, id)) return false;
      const today = todayKey();
      return changeTodo(id, (todo) => applyTodoMove(todo, { status }, today), STATUS_FIELDS, () => reopenTodoAction(id, status), {
        info: "Reopening todo",
        event: "store.todo.reopen",
        toast,
      });
    },
    [blockedByCap, changeTodo],
  );

  /** Remove a todo instantly; put it back in the same place if the server refuses. */
  const deleteTodo = useCallback(
    (id: string) =>
      removeTodo(id, () => deleteTodoAction(id), {
        info: "Deleting todo",
        event: "store.todo.delete",
        toast: "Couldn't delete todo",
      }),
    [removeTodo],
  );

  // Used when a recurring todo is turned into a habit: the habit action deletes it on the server.
  const forgetTodo = useCallback(
    (id: string) => setTodos((current) => current.filter((todo) => todo.id !== id)),
    [setTodos],
  );

  return useMemo(
    () => ({
      todos,
      todoSaving,
      olderTodoIdentityCounts,
      todoHistoryStart,
      hasMoreDoneTodos,
      loadingOlderDoneTodos,
      loadOlderDone,
      doneHistory,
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
      todoSaving,
      olderTodoIdentityCounts,
      todoHistoryStart,
      hasMoreDoneTodos,
      loadingOlderDoneTodos,
      loadOlderDone,
      doneHistory,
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
