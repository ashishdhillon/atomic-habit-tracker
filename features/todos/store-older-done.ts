"use client";

/**
 * "Load older" for done todos. The page first loads only the last 30 days of
 * completed todos; this hook fetches earlier ones a page at a time and adds
 * them to the todo list (skipping any already there). It remembers where the
 * last page stopped so the next click continues from that point.
 *
 * It also owns the per-identity counts of done todos that are NOT loaded
 * (from the server). Each todo a page brings in is taken off those counts,
 * because from then on it is counted as a loaded todo — so reopening,
 * deleting or relabelling it later shows up in the identity totals.
 */

import { useCallback, useRef, useState, type MutableRefObject } from "react";

import { clientLogger } from "@/lib/logger-client";
import type { ShowToast } from "@/lib/store/optimistic";
import type { Todo } from "@/lib/types";

import { listDoneTodosAction } from "./actions";

/** Where the next page starts: before this day, or on it after `afterId`. */
interface Cursor {
  before: string;
  afterId?: string;
}

/**
 * Take each newly loaded done todo off the "not loaded" identity counts
 * (labels trimmed and counted once per todo, as the server counts them).
 */
export function withoutLoadedTodos(counts: Record<string, number>, loaded: readonly Todo[]): Record<string, number> {
  if (loaded.length === 0) return counts;
  const next = { ...counts };
  for (const todo of loaded) {
    if (todo.status !== "done") continue;
    new Set(todo.identities.map((label) => label.trim()).filter(Boolean)).forEach((label) => {
      if (next[label] === undefined) return;
      next[label] = Math.max(0, next[label] - 1);
      if (next[label] === 0) delete next[label];
    });
  }
  return next;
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
  /** Done todos not loaded yet, counted per identity by the server. */
  initialIdentityCounts: Record<string, number>;
  todosRef: MutableRefObject<Todo[]>;
  setTodos: (update: (current: Todo[]) => Todo[]) => void;
  showToast: ShowToast;
}) {
  const { historyStart, initiallyHasMore, initialIdentityCounts, todosRef, setTodos, showToast } = options;
  const [olderTodoIdentityCounts, setOlderCounts] = useState(initialIdentityCounts);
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
      // Only todos not already on screen are new; they move from the counts to the list.
      const known = new Set(todosRef.current.map((todo) => todo.id));
      const fresh = page.todos.filter((todo) => !known.has(todo.id));
      setTodos((current) => mergeOlderTodos(current, fresh));
      setOlderCounts((counts) => withoutLoadedTodos(counts, fresh));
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
  }, [setTodos, showToast, todosRef]);

  return { hasMoreDoneTodos, loadingOlderDoneTodos, loadOlderDone, olderTodoIdentityCounts };
}
