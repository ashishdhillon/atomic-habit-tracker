"use client";

/**
 * Placing a todo on the Board or Week view (a drag or "Move to..."). The whole
 * target column is renumbered 0, 1, 2... in its new display order, so cards
 * never share a position. The screen updates first; then the status/date
 * change (if the card changed column) is saved, followed by the new order.
 * If saving fails, the cards go back to where they were.
 *
 * Only open (To do / Doing) cards have a manual order. Done cards are always
 * shown newest completion first, so they are left out of the renumbering:
 * dropping a card into Done just completes it, and dragging within Done
 * changes nothing. This also keeps every reorder within the open-todo cap.
 *
 * Placements are saved one at a time, in the order they were made (a single
 * queue for all cards). Each one works out the column order to save when its
 * turn comes, from what is on screen at that moment, so a quick second drag
 * is never overwritten by an older order that finishes saving later.
 *
 * When a save fails, only that placement's cards go back to their saved
 * numbers, and only those no later waiting placement also covers (that later
 * one saves what is on screen then, or puts the cards back itself if it fails).
 * A column move counts as saved as soon as the server accepts it, even if the
 * reorder after it fails.
 *
 * Each placement also takes its cards' turns in the per-todo queue (see
 * store-changes) the moment it is made, so a later tick, edit or delete of one
 * of those cards is saved after it, never overwritten by it.
 *
 * A placement can be gated on an edit queued just before it (the Week view's
 * series date change): if that edit fails, the order is not saved and the
 * cards go back.
 */

import { useCallback, useRef, type MutableRefObject } from "react";

import { clientLogger } from "@/lib/logger-client";
import type { ShowToast } from "@/lib/store/optimistic";
import type { Todo, TodoMove } from "@/lib/types";

import { reorderTodosAction } from "./actions";
import { isOpenStatus } from "./model/todo-caps";
import { applyTodoOrder } from "./model/todo-positions";

export function useTodoPlacement(options: {
  todosRef: MutableRefObject<Todo[]>;
  setTodos: (update: (current: Todo[]) => Todo[]) => void;
  moveTodo: (id: string, move: TodoMove, held?: boolean) => Promise<boolean>;
  holdTodo: (id: string) => { ready: Promise<unknown>; release: () => void };
  showToast: ShowToast;
  /** The last saved positions (shared with store-changes, so a failed delete knows a card's saved place). */
  savedPositions: MutableRefObject<Map<string, number>>;
}) {
  const { todosRef, setTodos, moveTodo, holdTodo, showToast, savedPositions: confirmed } = options;
  // The tail of the placement queue, and the cards each waiting or running placement covers, oldest first.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef<Array<ReadonlySet<string>>>([]);
  // Positions shown on screen but not saved yet (latest drop wins), and the last saved ones.
  const intended = useRef(new Map<string, number>());

  /** Put the not-yet-saved positions back on screen (a saved copy of a card may carry older numbers). */
  const showIntended = useCallback(
    () =>
      setTodos((current) =>
        current.map((todo) => {
          const position = intended.current.get(todo.id);
          return position === undefined || position === todo.position ? todo : { ...todo, position };
        }),
      ),
    [setTodos],
  );

  /** The column's open cards as they are on screen right now, in display order. */
  const currentOrder = useCallback(
    (columnIds: readonly string[]) => {
      const byId = new Map(todosRef.current.map((todo) => [todo.id, todo]));
      return columnIds
        .filter((todoId) => {
          const todo = byId.get(todoId);
          return todo !== undefined && isOpenStatus(todo.status);
        })
        .map((todoId, index) => ({ todoId, index, position: byId.get(todoId)!.position }))
        .sort((left, right) => left.position - right.position || left.index - right.index)
        .map((entry) => entry.todoId);
    },
    [todosRef],
  );

  /** Save one placement when its turn in the queue comes (skipped and undone if `after` failed). */
  const save = useCallback(
    async (id: string, move: TodoMove | null, columnIds: string[], covered: ReadonlySet<string>, after?: Promise<boolean>) => {
      // Failed cards go back to their saved numbers, except those a later waiting placement covers.
      const undo = (keep?: string) => {
        const later = pending.current.slice(pending.current.indexOf(covered) + 1);
        const revert = new Set(
          [...covered].filter((todoId) => todoId !== keep && !later.some((cards) => cards.has(todoId))),
        );
        for (const todoId of revert) intended.current.delete(todoId);
        setTodos((current) =>
          current.map((todo) => {
            const position = confirmed.current.get(todo.id);
            return position === undefined || !revert.has(todo.id) ? todo : { ...todo, position };
          }),
        );
      };

      // The related edit failed (and showed its own message), so the new order must not be saved either.
      if (after && !(await after.catch(() => false))) {
        undo();
        return false;
      }

      if (move) {
        const order = currentOrder(columnIds);
        const position = Math.max(order.indexOf(id), 0);
        const moved = await moveTodo(id, { ...move, position }, true);
        if (!moved) {
          undo();
          return false;
        }
        // The server now has this card at `position`; a later failed reorder must not undo that.
        confirmed.current.set(id, position);
        showIntended();
      }

      // Worked out now, not at drop time, so a newer drop on the same column is respected.
      const orderedIds = currentOrder(columnIds);
      try {
        await reorderTodosAction(orderedIds);
        orderedIds.forEach((todoId, index) => confirmed.current.set(todoId, index));
        clientLogger.info("Reordered todos", { event: "store.todo.reorder", count: orderedIds.length });
        return true;
      } catch (error) {
        clientLogger.error("Todo reorder failed", { event: "store.todo.reorder_failed", error });
        showToast("Couldn't save the order", "Please try again in a moment.");
        // A completed column move stays; only the numbering of the others is undone.
        undo(move ? id : undefined);
        return Boolean(move);
      }
    },
    [confirmed, currentOrder, moveTodo, setTodos, showIntended, showToast],
  );

  return useCallback(
    async (id: string, move: TodoMove | null, columnIds: string[], after?: Promise<boolean>) => {
      // The status each card will have after this move; done cards are not ranked.
      // A card placed by an earlier drop that is still saving counts as open.
      const statusOf = (todoId: string) =>
        todoId === id && move?.status ? move.status : todosRef.current.find((todo) => todo.id === todoId)?.status;
      const orderedIds = columnIds.filter((todoId) => {
        const status = statusOf(todoId);
        return status !== undefined && (isOpenStatus(status) || (todoId !== id && intended.current.has(todoId)));
      });
      if (!orderedIds.includes(id)) {
        // Into Done: just complete it (no position). Within Done: nothing to save.
        return move ? moveTodo(id, move) : (after ?? true);
      }

      // Remember the saved numbers (first time a card is touched) so a failed save can put it back.
      if (pending.current.length === 0) {
        intended.current.clear();
        confirmed.current.clear();
      }
      for (const todo of todosRef.current) {
        if (orderedIds.includes(todo.id) && !confirmed.current.has(todo.id)) confirmed.current.set(todo.id, todo.position);
      }
      // The screen changes straight away; saving waits its turn.
      orderedIds.forEach((todoId, index) => intended.current.set(todoId, index));
      setTodos((current) => applyTodoOrder(current, orderedIds));

      const covered: ReadonlySet<string> = new Set(orderedIds);
      pending.current.push(covered);
      // Take the cards' per-todo turns now, so later ticks/edits of them wait for this placement.
      const holds = orderedIds.map((todoId) => holdTodo(todoId));
      const run = async () => {
        try {
          await Promise.all(holds.map((held) => held.ready));
          return await save(id, move, orderedIds, covered, after);
        } finally {
          pending.current = pending.current.filter((cards) => cards !== covered);
          holds.forEach((held) => held.release());
        }
      };
      const result = queue.current.then(run, run);
      queue.current = result.catch(() => undefined);
      return result;
    },
    [confirmed, holdTodo, moveTodo, save, setTodos, todosRef],
  );
}