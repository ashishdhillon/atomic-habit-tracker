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
 *
 * Each change also names the fields it owns (a favourite owns `favorite`, an
 * edit owns the fields it sends, a move owns status/position/dates it sets).
 * A late server answer or an undo only touches those fields, so it can never
 * wipe out a newer change to other fields, such as a drag that saved a new
 * order (positions belong to the placement queue in store-placement).
 */

import { useCallback, useMemo, useRef, useState, type MutableRefObject } from "react";

import { clientLogger } from "@/lib/logger-client";
import { optimistic, type ShowToast } from "@/lib/store/optimistic";
import type { Todo } from "@/lib/types";

import { copyTodoFields, reconcileTodos, reinsertTodo, type TodoField } from "./model/todo-local";
import { todoRefusalMessage } from "./model/todo-refusals";

type Refusal = { ok: false; reason: string };

/** A save shows "Saving…" on its todo once it has taken this long (fast saves never flicker). */
export const SAVING_NOTICE_MS = 600;
/**
 * After this long the todo shows "Still saving…" and a toast explains that the
 * change stays on screen until the server answers (up to `SAVE_GIVE_UP_MS`). Nothing is undone or re-sent
 * at that point: the late answer is reconciled like any other (kept on
 * success, undone with a "Couldn't …" toast on failure).
 */
export const SAVE_SLOW_MS = 8_000;
export const SAVE_SLOW_TITLE = "Still saving todo";
export const SAVE_SLOW_MESSAGE = "The server is slow. Your change stays on screen until it is confirmed.";
/**
 * A save with no answer after this long (a stalled connection) is given up:
 * the change is undone with a "Couldn't save todo" toast and later changes to
 * the todo are sent again. A late success is still shown; a late failure is ignored.
 */
export const SAVE_GIVE_UP_MS = 60_000;
export const SAVE_GIVE_UP_MESSAGE = "Couldn't confirm the change. Try again, or reload to see what was saved.";

/** A todo whose change is waiting for the server: "saving", or "slow" past `SAVE_SLOW_MS`. */
export type TodoSaving = "saving" | "slow";
type ChangeResult = { ok: true; todo: Todo; next?: Todo | null; removedNextId?: string | null } | Refusal;

/** One change that is shown on screen but not yet confirmed by the server. */
interface PendingChange {
  change: (todo: Todo) => Todo;
  fields: readonly TodoField[];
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
  /** Server-saved positions of cards whose on-screen order is not saved yet (shared with store-placement). */
  savedPositions: MutableRefObject<Map<string, number>>;
}) {
  const { todosRef, setTodos, showToast, refused, savedPositions } = options;
  // Per todo id: the tail of its server-call queue, the last confirmed version and the changes still waiting.
  const queues = useRef(new Map<string, Promise<unknown>>());
  const confirmed = useRef(new Map<string, Todo>());
  const pending = useRef(new Map<string, PendingChange[]>());
  // Per todo id: whether a slow save is shown on screen ("Saving…" / "Still saving…").
  // Saves past `SAVE_SLOW_MS` right now: the slow toast shows once per slow spell, not per change.
  const slowCount = useRef(0);
  const [saving, setSaving] = useState<Readonly<Record<string, TodoSaving>>>({});
  const markSaving = useCallback((id: string, value: TodoSaving | null, onlyIfIdle = false) => {
    setSaving((current) => {
      if (value === null) {
        if (!(id in current)) return current;
        const rest = { ...current };
        delete rest[id];
        return rest;
      }
      if (current[id] === value || (onlyIfIdle && current[id])) return current;
      return { ...current, [id]: value };
    });
  }, []);

  /**
   * Take `fields` (plus every field a still-waiting change owns) from `base`,
   * keep everything else from `row`, then re-apply the still-waiting changes.
   */
  const withPending = useCallback((id: string, row: Todo, base: Todo, fields: readonly TodoField[]) => {
    const waiting = pending.current.get(id) ?? [];
    const owned = [...new Set([...fields, ...waiting.flatMap((item) => item.fields)])];
    return waiting.reduce((todo, item) => item.change(todo), copyTodoFields(row, base, owned));
  }, []);

  const forget = useCallback((id: string, item: PendingChange) => {
    const left = (pending.current.get(id) ?? []).filter((entry) => entry !== item);
    if (left.length > 0) pending.current.set(id, left);
    else {
      pending.current.delete(id);
      confirmed.current.delete(id);
    }
  }, []);

  /** The server's copy of an on-screen row: a drag that is still saving does not count yet. */
  const asSaved = useCallback(
    (todo: Todo): Todo => {
      const position = savedPositions.current.get(todo.id);
      return position === undefined || position === todo.position ? todo : { ...todo, position };
    },
    [savedPositions],
  );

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

  /**
   * Reserve a todo's turn now for a write that will run later (a Board/Week
   * placement waiting in its own queue). Later changes to that todo wait until
   * `release` is called, so they are saved after it, in the order the user made
   * them. `ready` settles once every earlier change to the todo has finished.
   */
  const hold = useCallback((id: string) => {
    let release!: () => void;
    const finished = new Promise<void>((resolve) => {
      release = resolve;
    });
    const before = queues.current.get(id) ?? Promise.resolve();
    const tail = before.then(() => finished);
    queues.current.set(id, tail);
    void tail.then(() => {
      if (queues.current.get(id) === tail) queues.current.delete(id);
    });
    return { ready: before, release };
  }, []);

  const change = useCallback(
    async <R extends ChangeResult>(
      id: string,
      change: (todo: Todo) => Todo,
      fields: readonly TodoField[],
      action: () => Promise<R>,
      log: ChangeLog,
      // True when the caller already holds this todo's turn (see `hold`).
      held = false,
    ) => {
      const current = todosRef.current.find((todo) => todo.id === id);
      if (!current) {
        showToast(log.toast, todoRefusalMessage("not_found"));
        return false;
      }
      // With nothing in flight, what is on screen is what the server has (apart from an unsaved drag).
      if (!pending.current.has(id)) confirmed.current.set(id, asSaved(current));
      const item: PendingChange = { change, fields };
      // A held write was asked for before every change still waiting now, so it goes first.
      const later = held ? (pending.current.get(id) ?? []) : [];
      pending.current.set(id, held ? [item, ...later] : [...(pending.current.get(id) ?? []), item]);

      /** Show the server's saved version of this change's fields. */
      const adopt = (answer: Extract<ChangeResult, { ok: true }>) => {
        // Only what this change was about is taken from the server's answer.
        const saved = copyTodoFields(confirmed.current.get(id) ?? answer.todo, answer.todo, [...fields, "updatedAt"]);
        if (pending.current.has(id)) confirmed.current.set(id, saved);
        setTodos((list) => {
          const row = list.find((todo) => todo.id === id);
          const merged = row ? withPending(id, row, saved, [...fields, "updatedAt"]) : saved;
          return reconcileTodos(list, id, merged, answer);
        });
      };

      const noticeTimer = setTimeout(() => markSaving(id, "saving", true), SAVING_NOTICE_MS);
      let slow = false;
      const slowTimer = setTimeout(() => {
        slow = true;
        markSaving(id, "slow");
        clientLogger.warn("Todo save is slow", { event: `${log.event}_slow`, todoId: id });
        if ((slowCount.current += 1) === 1) showToast(SAVE_SLOW_TITLE, SAVE_SLOW_MESSAGE);
      }, SAVE_SLOW_MS);
      // Counted from when the call is sent, not while it waits its turn.
      const send = () => {
        const call = action();
        return new Promise<R>((resolve, reject) => {
          let gaveUp = false;
          const timer = setTimeout(() => {
            gaveUp = true;
            clientLogger.warn("Todo save gave up", { event: `${log.event}_gave_up`, todoId: id });
            reject(new Error(SAVE_GIVE_UP_MESSAGE));
          }, SAVE_GIVE_UP_MS);
          call.then(
            (answer) => {
              clearTimeout(timer);
              if (!gaveUp) resolve(answer);
              else if (answer.ok) adopt(answer);
            },
            (error: unknown) => {
              clearTimeout(timer);
              if (!gaveUp) reject(error);
            },
          );
        });
      };
      const result = await optimistic<R>({
        apply: () => {
          const shown = (todo: Todo) => later.reduce((next, entry) => entry.change(next), change(todo));
          setTodos((list) => list.map((todo) => (todo.id === id ? shown(todo) : todo)));
          clientLogger.info(log.info, { event: log.event, todoId: id, ...log.context });
          return () => {
            const base = confirmed.current.get(id) ?? current;
            forget(id, item);
            setTodos((list) => list.map((todo) => (todo.id === id ? withPending(id, todo, base, fields) : todo)));
          };
        },
        action: () => (held ? send() : enqueue(id, send)),
        isRefused: (answer) => !answer.ok,
        onRefused: refused(log.toast, `${log.event}_refused`),
        onSuccess: (answer) => {
          if (!answer.ok) return;
          forget(id, item);
          adopt(answer);
        },
        failure: { log: `${log.info} failed`, event: `${log.event}_failed`, context: { todoId: id }, toast: log.toast },
        showToast,
      }).finally(() => {
        clearTimeout(noticeTimer);
        clearTimeout(slowTimer);
        if (slow) slowCount.current -= 1;
        if (!pending.current.has(id)) markSaving(id, null);
      });
      return result?.ok === true;
    },
    [asSaved, enqueue, forget, markSaving, refused, setTodos, showToast, todosRef, withPending],
  );

  /** Remove a todo instantly; put it back in the same place if the server refuses. */
  const remove = useCallback(
    async (id: string, action: () => Promise<{ ok: true } | Refusal>, log: ChangeLog) => {
      const index = todosRef.current.findIndex((todo) => todo.id === id);
      if (index === -1) return false;
      const current = todosRef.current[index];
      if (!pending.current.has(id)) confirmed.current.set(id, asSaved(current));
      // Fields that earlier, still-unconfirmed changes may have altered in `current`.
      const unconfirmed = (pending.current.get(id) ?? []).flatMap((entry) => entry.fields);
      // Kept in the waiting list so earlier changes still record what the server confirmed.
      const item: PendingChange = { change: (todo) => todo, fields: [] };
      pending.current.set(id, [...(pending.current.get(id) ?? []), item]);

      const result = await optimistic({
        apply: () => {
          setTodos((list) => list.filter((todo) => todo.id !== id));
          clientLogger.info(log.info, { event: log.event, todoId: id });
          return () => {
            // The hidden row missed any drag undo, so its place comes from the latest saved positions.
            const base = asSaved(confirmed.current.get(id) ?? current);
            forget(id, item);
            setTodos((list) => reinsertTodo(list, withPending(id, current, base, [...unconfirmed, "position"]), index));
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
    [asSaved, enqueue, forget, refused, setTodos, showToast, todosRef, withPending],
  );

  return useMemo(() => ({ change, remove, hold, saving }), [change, remove, hold, saving]);
}
