"use client";

/**
 * Safe optimistic edits of one existing todo (update, move, complete, reopen)
 * and its deletion.
 *
 * Changes to the same todo are sent to the server one after another (a small
 * queue per todo id), never at the same time. The store also remembers the
 * last version of each todo that the server confirmed. That makes undoing a
 * failed change precise when several changes are in flight:
 * - on failure, the todo goes back to the confirmed version with every change
 *   that is still waiting re-applied on top, so only the failed change is lost;
 * - on success, the server's version becomes the confirmed one and the
 *   still-waiting changes are re-applied on top, so they are not wiped out.
 * A delete waits in the same queue; if it fails, the todo comes back in its
 * confirmed version (not the unconfirmed one that was on screen).
 */

import { useCallback, useMemo, useRef, type MutableRefObject } from "react";

import { clientLogger } from "@/lib/logger-client";
import { optimistic, type ShowToast } from "@/lib/store/optimistic";
import type { Todo } from "@/lib/types";

import { reconcileTodos, reinsertTodo } from "./model/todo-local";
import { todoRefusalMessage } from "./model/todo-refusals";

type Refusal = { ok: false; reason: string };
type ChangeResult = { ok: true; todo: Todo; next?: Todo | null; removedNextId?: string | null } | Refusal;

/** One change that is shown on screen but not yet confirmed by the server. */
interface PendingChange {
  change: (todo: Todo) => Todo;
}

export interface ChangeLog {
  info: string;
  event: string;
  toast: string;
  context?: Record<string, unknown>;
}

export function useTodoChanges(options: {
  todosRef: MutableRefObject<Todo[]>;
  setTodos: (update: (current: Todo[]) => Todo[]) => void;
  showToast: ShowToast;
  refused: (toastTitle: string, event: string) => (result: { ok: boolean }) => void;
}) {
  const { todosRef, setTodos, showToast, refused } = options;
  // Per todo id: the tail of its server-call queue, the last confirmed version and the changes still waiting.
  const queues = useRef(new Map<string, Promise<unknown>>());
  const confirmed = useRef(new Map<string, Todo>());
  const pending = useRef(new Map<string, PendingChange[]>());

  /** Show `base` with every still-waiting change for that todo applied on top. */
  const showWithPending = useCallback(
    (id: string, base: Todo) => {
      const waiting = pending.current.get(id) ?? [];
      const shown = waiting.reduce((todo, item) => item.change(todo), base);
      setTodos((current) => current.map((todo) => (todo.id === id ? shown : todo)));
    },
    [setTodos],
  );

  const forget = useCallback((id: string, item: PendingChange) => {
    const left = (pending.current.get(id) ?? []).filter((entry) => entry !== item);
    if (left.length > 0) pending.current.set(id, left);
    else {
      pending.current.delete(id);
      confirmed.current.delete(id);
    }
  }, []);

  /** Run `action` after any earlier server call for the same todo has finished. */
  const enqueue = useCallback(<R,>(id: string, action: () => Promise<R>): Promise<R> => {
    const before = queues.current.get(id);
    const run = before ? before.then(action, action) : action();
    const tail = run.catch(() => undefined);
    queues.current.set(id, tail);
    void tail.then(() => {
      if (queues.current.get(id) === tail) queues.current.delete(id);
    });
    return run;
  }, []);

  const change = useCallback(
    async <R extends ChangeResult>(id: string, change: (todo: Todo) => Todo, action: () => Promise<R>, log: ChangeLog) => {
      const current = todosRef.current.find((todo) => todo.id === id);
      if (!current) {
        showToast(log.toast, todoRefusalMessage("not_found"));
        return false;
      }
      // With nothing in flight, what is on screen is what the server has.
      if (!pending.current.has(id)) confirmed.current.set(id, current);
      const item: PendingChange = { change };
      pending.current.set(id, [...(pending.current.get(id) ?? []), item]);

      const result = await optimistic<R>({
        apply: () => {
          setTodos((list) => list.map((todo) => (todo.id === id ? change(todo) : todo)));
          clientLogger.info(log.info, { event: log.event, todoId: id, ...log.context });
          return () => {
            const base = confirmed.current.get(id) ?? current;
            forget(id, item);
            showWithPending(id, base);
          };
        },
        action: () => enqueue(id, action),
        isRefused: (answer) => !answer.ok,
        onRefused: refused(log.toast, `${log.event}_refused`),
        onSuccess: (answer) => {
          if (!answer.ok) return;
          forget(id, item);
          if (pending.current.has(id)) confirmed.current.set(id, answer.todo);
          setTodos((list) => reconcileTodos(list, id, answer.todo, answer));
          showWithPending(id, answer.todo);
        },
        failure: { log: `${log.info} failed`, event: `${log.event}_failed`, context: { todoId: id }, toast: log.toast },
        showToast,
      });
      return result?.ok === true;
    },
    [enqueue, forget, refused, setTodos, showToast, showWithPending, todosRef],
  );

  /** Remove a todo instantly; put it back in the same place if the server refuses. */
  const remove = useCallback(
    async (id: string, action: () => Promise<{ ok: true } | Refusal>, log: ChangeLog) => {
      const index = todosRef.current.findIndex((todo) => todo.id === id);
      if (index === -1) return false;
      const current = todosRef.current[index];
      if (!pending.current.has(id)) confirmed.current.set(id, current);
      // Kept in the waiting list so earlier changes still record what the server confirmed.
      const item: PendingChange = { change: (todo) => todo };
      pending.current.set(id, [...(pending.current.get(id) ?? []), item]);

      const result = await optimistic({
        apply: () => {
          setTodos((list) => list.filter((todo) => todo.id !== id));
          clientLogger.info(log.info, { event: log.event, todoId: id });
          return () => {
            const base = confirmed.current.get(id) ?? current;
            forget(id, item);
            const waiting = pending.current.get(id) ?? [];
            const shown = waiting.reduce((todo, entry) => entry.change(todo), base);
            setTodos((list) => reinsertTodo(list, shown, index));
          };
        },
        action: () => enqueue(id, action),
        isRefused: (answer) => !answer.ok,
        onRefused: refused(log.toast, `${log.event}_refused`),
        onSuccess: () => forget(id, item),
        failure: { log: `${log.info} failed`, event: `${log.event}_failed`, context: { todoId: id }, toast: log.toast },
        showToast,
      });
      return result?.ok === true;
    },
    [enqueue, forget, refused, setTodos, showToast, todosRef],
  );

  return useMemo(() => ({ change, remove }), [change, remove]);
}
