"use client";

/**
 * "Load older" for done todos. The page first loads only the last 30 days of
 * completed todos; this hook fetches earlier ones a page at a time and adds
 * them to the todo list (skipping any already there). It remembers where the
 * last page stopped so the next click continues from that point.
 */

import { useCallback, useRef, useState } from "react";

import { clientLogger } from "@/lib/logger-client";
import type { ShowToast } from "@/lib/store/optimistic";
import type { Todo } from "@/lib/types";

import { listDoneTodosAction } from "./actions";

/** Where the next page starts: before this day, or on it after `afterId`. */
interface Cursor {
  before: string;
  afterId?: string;
}

/** Add fetched todos to the end of the list, skipping ids already loaded. */
export function mergeOlderTodos(current: Todo[], older: Todo[]): Todo[] {
  const known = new Set(current.map((todo) => todo.id));
  const fresh = older.filter((todo) => !known.has(todo.id));
  return fresh.length === 0 ? current : [...current, ...fresh];
}

export function useOlderDoneTodos(options: {
  historyStart: string | null;
  initiallyHasMore: boolean;

  setTodos: (update: (current: Todo[]) => Todo[]) => void;
  showToast: ShowToast;
}) {
  const { historyStart, initiallyHasMore, setTodos, showToast } = options;
  const [hasMoreDoneTodos, setHasMore] = useState(initiallyHasMore && historyStart !== null);
  const [loadingOlderDoneTodos, setLoading] = useState(false);
  const cursor = useRef<Cursor | null>(historyStart ? { before: historyStart } : null);
  // A synchronous guard so a double-click does not fetch the same page twice.
  const inFlight = useRef(false);

  const loadOlderDone = useCallback(async () => {
    const from = cursor.current;
    if (!from || inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      const page = await listDoneTodosAction({ before: from.before, afterId: from.afterId });
      setTodos((current) => mergeOlderTodos(current, page.todos));
      const last = page.todos.at(-1);
      if (last?.completedOn) cursor.current = { before: last.completedOn, afterId: last.id };
      setHasMore(page.hasMore && Boolean(last));
      clientLogger.info("Loaded older done todos", { event: "store.todo.load_older", count: page.todos.length });
    } catch (error) {
      clientLogger.error("Loading older done todos failed", { event: "store.todo.load_older_failed", error });
      showToast("Couldn't load older todos", "Please try again in a moment.");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [setTodos, showToast]);

  return { hasMoreDoneTodos, loadingOlderDoneTodos, loadOlderDone };
}
