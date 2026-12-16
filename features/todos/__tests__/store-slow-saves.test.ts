import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { completeTodoAction, updateTodoAction } from "@/features/todos/actions";
import { useTodosSlice } from "@/features/todos/store";
import { SAVE_TIMEOUT_MESSAGE, SAVE_TIMEOUT_MS } from "@/features/todos/store-changes";
import { testTodo } from "@/lib/test/fixtures";
import type { Todo } from "@/lib/types";

/**
 * Slow database writes: an edit shows at once, a write that never answers is
 * undone after the timeout with a retry hint, and a late answer still wins.
 */

vi.mock("@/features/todos/actions", () => ({
  createTodoAction: vi.fn(),
  updateTodoAction: vi.fn(),
  moveTodoAction: vi.fn(),
  completeTodoAction: vi.fn(),
  reopenTodoAction: vi.fn(),
  deleteTodoAction: vi.fn(),
  listDoneTodosAction: vi.fn(),
  reorderTodosAction: vi.fn(),
}));

type UpdateResult = Awaited<ReturnType<typeof updateTodoAction>>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const original = testTodo({ id: "t", title: "Stretch", favorite: false, status: "todo" });
const other = testTodo({ id: "u", title: "Read", favorite: false, status: "todo" });

function renderSlice(todos: Todo[] = [original, other]) {
  const showToast = vi.fn();
  return { showToast, ...renderHook(() => useTodosSlice({ todos }, showToast)) };
}

const find = (todos: Todo[], id: string) => todos.find((todo) => todo.id === id);

describe("todos store: slow saves", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(updateTodoAction).mockReset();
    vi.mocked(completeTodoAction).mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("shows a slow edit at once and keeps it when the server answers before the timeout", async () => {
    const slow = deferred<UpdateResult>();
    vi.mocked(updateTodoAction).mockReturnValue(slow.promise);
    const { result, showToast } = renderSlice();

    let saved!: Promise<boolean>;
    act(() => {
      saved = result.current.updateTodo("t", { title: "Stretch well" });
    });
    expect(find(result.current.todos, "t")?.title).toBe("Stretch well");

    await act(async () => {
      vi.advanceTimersByTime(SAVE_TIMEOUT_MS - 1);
      slow.resolve({ ok: true, todo: { ...original, title: "Stretch well" } });
      expect(await saved).toBe(true);
    });
    expect(find(result.current.todos, "t")?.title).toBe("Stretch well");
    expect(showToast).not.toHaveBeenCalled();
  });

  it("undoes a write that never answers, explains it, and does not block other todos", async () => {
    vi.mocked(updateTodoAction).mockImplementation((id) =>
      id === "t" ? new Promise<UpdateResult>(() => {}) : Promise.resolve({ ok: true, todo: { ...other, favorite: true } }),
    );
    const { result, showToast } = renderSlice();

    let stuck!: Promise<boolean>;
    act(() => {
      stuck = result.current.updateTodo("t", { title: "Stretch well" });
    });
    // A different todo saves normally while the first one hangs.
    await act(async () => {
      expect(await result.current.updateTodo("u", { favorite: true })).toBe(true);
    });
    expect(find(result.current.todos, "u")?.favorite).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(SAVE_TIMEOUT_MS);
      expect(await stuck).toBe(false);
    });
    expect(find(result.current.todos, "t")?.title).toBe("Stretch");
    expect(showToast).toHaveBeenCalledWith("Couldn't save todo", SAVE_TIMEOUT_MESSAGE);
  });

  it("shows a late success after the timeout without wiping a newer edit", async () => {
    const late = deferred<UpdateResult>();
    vi.mocked(updateTodoAction).mockReturnValueOnce(late.promise);
    const newer = deferred<UpdateResult>();
    vi.mocked(updateTodoAction).mockReturnValueOnce(newer.promise);
    const { result } = renderSlice();

    let first!: Promise<boolean>;
    act(() => {
      first = result.current.updateTodo("t", { title: "Stretch well" });
    });
    await act(async () => {
      vi.advanceTimersByTime(SAVE_TIMEOUT_MS);
      await first;
    });
    // The user stars it while the timed-out title write is still in the queue.
    act(() => {
      void result.current.updateTodo("t", { favorite: true });
    });
    expect(updateTodoAction).toHaveBeenCalledTimes(1);

    await act(async () => {
      late.resolve({ ok: true, todo: { ...original, title: "Stretch well" } });
      await Promise.resolve();
    });
    // The late title is shown, the unsaved star stays, and only now is the star sent (no overlap).
    expect(find(result.current.todos, "t")).toMatchObject({ title: "Stretch well", favorite: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(updateTodoAction).toHaveBeenCalledTimes(2);
  });

  it("ignores a late refusal after the timeout already undid the change", async () => {
    const late = deferred<UpdateResult>();
    vi.mocked(updateTodoAction).mockReturnValue(late.promise);
    const { result } = renderSlice();

    let first!: Promise<boolean>;
    act(() => {
      first = result.current.updateTodo("t", { title: "Stretch well" });
    });
    await act(async () => {
      vi.advanceTimersByTime(SAVE_TIMEOUT_MS);
      await first;
      late.resolve({ ok: false, reason: "not_found" });
      await Promise.resolve();
    });
    expect(find(result.current.todos, "t")?.title).toBe("Stretch");
  });
});
