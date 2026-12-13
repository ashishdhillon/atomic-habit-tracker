import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { completeTodoAction, deleteTodoAction, updateTodoAction } from "@/features/todos/actions";
import { useTodosSlice } from "@/features/todos/store";
import { testTodo } from "@/lib/test/fixtures";
import type { Todo } from "@/lib/types";

/**
 * Two quick changes to the same todo (e.g. star it, then tick it off) while
 * the first is still saving. Each failure must undo only its own change.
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

/** A promise the test settles by hand, to hold a server call "in flight". */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const original = testTodo({ id: "t", title: "Stretch", favorite: false, status: "todo" });
const favourited = { ...original, favorite: true };
const completed = { ...original, status: "done" as const, completedOn: "2030-01-09" };

function renderSlice(todos: Todo[] = [original]) {
  return renderHook(() => useTodosSlice({ todos }, vi.fn()));
}

describe("todos store: overlapping changes to one todo", () => {
  beforeEach(() => {
    vi.mocked(updateTodoAction).mockReset();
    vi.mocked(completeTodoAction).mockReset();
    vi.mocked(deleteTodoAction).mockReset();
  });

  it("sends the second change only after the first one has finished", async () => {
    // Given: a favourite change still saving
    const first = deferred<Awaited<ReturnType<typeof updateTodoAction>>>();
    vi.mocked(updateTodoAction).mockReturnValue(first.promise);
    vi.mocked(completeTodoAction).mockResolvedValue({ ok: true, todo: { ...favourited, status: "done" }, next: null });
    const { result } = renderSlice();

    // When: the todo is completed before the favourite is saved
    let favouriteDone!: Promise<boolean>;
    let completeDone!: Promise<boolean>;
    act(() => {
      favouriteDone = result.current.updateTodo("t", { favorite: true });
      completeDone = result.current.completeTodo("t");
    });

    // Then: the complete call waits for the favourite call
    expect(completeTodoAction).not.toHaveBeenCalled();
    await act(async () => {
      first.resolve({ ok: true, todo: favourited });
      await favouriteDone;
      await completeDone;
    });
    expect(completeTodoAction).toHaveBeenCalledTimes(1);
  });

  it("returns to the original when both changes fail", async () => {
    // Given: favourite and complete will both fail
    const first = deferred<Awaited<ReturnType<typeof updateTodoAction>>>();
    vi.mocked(updateTodoAction).mockReturnValue(first.promise);
    vi.mocked(completeTodoAction).mockRejectedValue(new Error("offline"));
    const { result } = renderSlice();

    // When: both are made, then both fail
    let calls!: Promise<boolean[]>;
    act(() => {
      calls = Promise.all([result.current.updateTodo("t", { favorite: true }), result.current.completeTodo("t")]);
    });
    await act(async () => {
      first.reject(new Error("offline"));
      await calls;
    });

    // Then: the todo is exactly as it started
    expect(result.current.todos).toEqual([original]);
  });

  it("keeps only the second change when the first fails and the second succeeds", async () => {
    // Given: the favourite fails, the complete succeeds
    const first = deferred<Awaited<ReturnType<typeof updateTodoAction>>>();
    vi.mocked(updateTodoAction).mockReturnValue(first.promise);
    vi.mocked(completeTodoAction).mockResolvedValue({ ok: true, todo: completed, next: null });
    const { result } = renderSlice();

    // When
    let calls!: Promise<boolean[]>;
    act(() => {
      calls = Promise.all([result.current.updateTodo("t", { favorite: true }), result.current.completeTodo("t")]);
    });

    await act(async () => {
      first.reject(new Error("offline"));
      await calls;
    });

    // Then: the todo is done but not starred
    expect(result.current.todos[0]).toMatchObject({ status: "done", favorite: false });
  });

  it("does not wipe out a newer change that is still saving when an earlier one succeeds", async () => {
    // Given: the favourite succeeds while the complete is still saving
    const first = deferred<Awaited<ReturnType<typeof updateTodoAction>>>();
    const second = deferred<Awaited<ReturnType<typeof completeTodoAction>>>();
    vi.mocked(updateTodoAction).mockReturnValue(first.promise);
    vi.mocked(completeTodoAction).mockReturnValue(second.promise);
    const { result } = renderSlice();
    let calls!: Promise<boolean[]>;
    act(() => {
      calls = Promise.all([result.current.updateTodo("t", { favorite: true }), result.current.completeTodo("t")]);
    });

    // When: only the favourite's answer has arrived
    await act(async () => {
      first.resolve({ ok: true, todo: favourited });
      await first.promise;
    });

    // Then: the screen still shows the pending completion on top of the saved favourite
    expect(result.current.todos[0]).toMatchObject({ favorite: true, status: "done" });

    // And when the completion is saved, both stay
    await act(async () => {
      second.resolve({ ok: true, todo: { ...favourited, status: "done", completedOn: "2030-01-09" }, next: null });
      await calls;
    });
    expect(result.current.todos[0]).toMatchObject({ favorite: true, status: "done" });
  });

  it("waits for an earlier change before deleting, and restores the confirmed todo when both fail", async () => {
    // Given: a favourite still saving, then a delete; both will fail
    const first = deferred<Awaited<ReturnType<typeof updateTodoAction>>>();
    vi.mocked(updateTodoAction).mockReturnValue(first.promise);
    vi.mocked(deleteTodoAction).mockRejectedValue(new Error("offline"));
    const other = testTodo({ id: "other", title: "Read" });
    const { result } = renderSlice([original, other]);

    // When: the starred todo is deleted while the star is saving
    let calls!: Promise<boolean[]>;
    act(() => {
      calls = Promise.all([result.current.updateTodo("t", { favorite: true }), result.current.deleteTodo("t")]);
    });

    // Then: the delete waits its turn
    expect(deleteTodoAction).not.toHaveBeenCalled();
    await act(async () => {
      first.reject(new Error("offline"));
      await calls;
    });

    // And: the todo comes back in its place, as the server last confirmed it (not starred)
    expect(result.current.todos).toEqual([original, other]);
  });
});