import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { listDoneTodosAction } from "@/features/todos/actions";
import { useTodosSlice } from "@/features/todos/store";
import { testTodo } from "@/lib/test/fixtures";
import type { Todo } from "@/lib/types";

/**
 * "Load older" in the todos slice: older done todos are fetched a page at a
 * time, added once each, and the button disappears when nothing is left.
 */

vi.mock("@/features/todos/actions", () => ({
  createTodoAction: vi.fn(),
  updateTodoAction: vi.fn(),
  moveTodoAction: vi.fn(),
  completeTodoAction: vi.fn(),
  reopenTodoAction: vi.fn(),
  deleteTodoAction: vi.fn(),
  listDoneTodosAction: vi.fn(),
}));

const HISTORY_START = "2030-03-01";
const done = (id: string, completedOn: string) => testTodo({ id, status: "done", completedOn });

function renderSlice(todos: Todo[], hasOlderDoneTodos = true) {
  const showToast = vi.fn();
  const view = renderHook(() =>
    useTodosSlice({ todos, olderTodoIdentityCounts: {}, todoHistoryStart: HISTORY_START, hasOlderDoneTodos }, showToast),
  );
  return { ...view, showToast };
}

describe("todos store: loading older done todos", () => {
  beforeEach(() => {
    vi.mocked(listDoneTodosAction).mockReset();
  });

  it("appends a page of older todos, skipping ones already loaded, and continues from the last one", async () => {
    // Given: one recent done todo loaded, and a server page that repeats it next to two older todos
    const { result } = renderSlice([done("recent", "2030-03-20")]);
    vi.mocked(listDoneTodosAction).mockResolvedValueOnce({
      todos: [done("recent", "2030-03-20"), done("old_1", "2030-02-10"), done("old_2", "2030-02-09")],
      hasMore: true,
    });

    // When: "Load older" is pressed
    await act(() => result.current.loadOlderDone());

    // Then: each todo appears once and more can still be loaded
    expect(result.current.todos.map((todo) => todo.id)).toEqual(["recent", "old_1", "old_2"]);
    expect(result.current.hasMoreDoneTodos).toBe(true);
    expect(listDoneTodosAction).toHaveBeenLastCalledWith({ before: HISTORY_START, afterId: undefined });

    // And When: it is pressed again, the next page starts after the last todo shown
    vi.mocked(listDoneTodosAction).mockResolvedValueOnce({ todos: [done("old_3", "2030-01-01")], hasMore: false });
    await act(() => result.current.loadOlderDone());

    // Then: the cursor moved on and the button can disappear
    expect(listDoneTodosAction).toHaveBeenLastCalledWith({ before: "2030-02-09", afterId: "old_2" });
    expect(result.current.todos.map((todo) => todo.id)).toEqual(["recent", "old_1", "old_2", "old_3"]);
    expect(result.current.hasMoreDoneTodos).toBe(false);
  });

  it("offers no older page when the server said there is no older history", () => {
    // Given / When: the snapshot reports no older done todos
    const { result } = renderSlice([], false);
    // Then
    expect(result.current.hasMoreDoneTodos).toBe(false);
  });

  it("keeps the list and shows a toast when loading fails", async () => {
    // Given: the request fails
    const { result, showToast } = renderSlice([done("recent", "2030-03-20")]);
    vi.mocked(listDoneTodosAction).mockRejectedValueOnce(new Error("offline"));

    // When
    await act(() => result.current.loadOlderDone());

    // Then: nothing changes, the user is told, and they can try again
    expect(result.current.todos.map((todo) => todo.id)).toEqual(["recent"]);
    expect(result.current.hasMoreDoneTodos).toBe(true);
    expect(result.current.loadingOlderDoneTodos).toBe(false);
    expect(showToast).toHaveBeenCalledWith("Couldn't load older todos", expect.any(String));
  });
});
