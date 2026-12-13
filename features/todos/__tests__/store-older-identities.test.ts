import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { deleteTodoAction, listDoneTodosAction, reopenTodoAction, updateTodoAction } from "@/features/todos/actions";
import { useTodosSlice } from "@/features/todos/store";
import { withoutLoadedTodos } from "@/features/todos/store-older-done";
import { testTodo } from "@/lib/test/fixtures";
import type { Todo } from "@/lib/types";

/**
 * Identity totals after "Load older": every done todo must be counted exactly
 * once — either as a loaded todo or in the server's "not loaded" counts — so
 * later changes to a loaded old todo show up in the totals.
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

const RUNNER = "a runner";
const oldRun = testTodo({ id: "old_run", status: "done", completedOn: "2030-02-10", identities: [RUNNER] });

/** What the identity card would show: loaded done todos plus the unloaded counts. */
function runnerTotal(todos: readonly Todo[], counts: Record<string, number>): number {
  const loaded = todos.filter((todo) => todo.status === "done" && todo.identities.includes(RUNNER)).length;
  return loaded + (counts[RUNNER] ?? 0);
}

async function renderAfterLoadOlder() {
  // Given: the server counted 2 unloaded runner todos; "Load older" brings one of them in
  const view = renderHook(() =>
    useTodosSlice(
      { todos: [], olderTodoIdentityCounts: { [RUNNER]: 2 }, todoHistoryStart: "2030-03-01", hasOlderDoneTodos: true },
      vi.fn(),
    ),
  );
  vi.mocked(listDoneTodosAction).mockResolvedValueOnce({ todos: [oldRun], hasMore: true });
  await act(() => view.result.current.loadOlderDone());
  return view;
}

describe("todos store: identity counts after loading older todos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Server answers stay pending so only the optimistic change is visible.
    const pending = () => new Promise<never>(() => {});
    vi.mocked(reopenTodoAction).mockImplementation(pending);
    vi.mocked(deleteTodoAction).mockImplementation(pending);
    vi.mocked(updateTodoAction).mockImplementation(pending);
  });

  it("moves a loaded todo out of the unloaded counts without changing the total", async () => {
    // When
    const { result } = await renderAfterLoadOlder();

    // Then: 1 loaded + 1 still unloaded = the same 2 as before
    expect(result.current.olderTodoIdentityCounts).toEqual({ [RUNNER]: 1 });
    expect(runnerTotal(result.current.todos, result.current.olderTodoIdentityCounts)).toBe(2);
  });

  it("lowers the total when the loaded old todo is reopened", async () => {
    const { result } = await renderAfterLoadOlder();

    // When
    act(() => void result.current.reopenTodo("old_run"));

    // Then
    expect(runnerTotal(result.current.todos, result.current.olderTodoIdentityCounts)).toBe(1);
  });

  it("lowers the total when the loaded old todo is deleted", async () => {
    const { result } = await renderAfterLoadOlder();

    // When
    act(() => void result.current.deleteTodo("old_run"));

    // Then
    expect(runnerTotal(result.current.todos, result.current.olderTodoIdentityCounts)).toBe(1);
  });

  it("moves the vote when the loaded old todo's identity changes", async () => {
    const { result } = await renderAfterLoadOlder();

    // When: it is relabelled to another identity
    act(() => void result.current.updateTodo("old_run", { identities: ["a writer"] }));

    // Then: the runner loses it
    expect(runnerTotal(result.current.todos, result.current.olderTodoIdentityCounts)).toBe(1);
  });
});

describe("withoutLoadedTodos", () => {
  it("counts each todo once per label, ignores open todos, and drops labels that reach zero", () => {
    // Given: a todo listing the runner twice (with spaces), an open todo, and a label the server never counted
    const loaded = [
      testTodo({ status: "done", identities: [" a runner", "a runner", "a reader"] }),
      testTodo({ status: "todo", identities: ["a writer"] }),
    ];

    // When
    const next = withoutLoadedTodos({ "a runner": 1, "a writer": 4 }, loaded);

    // Then
    expect(next).toEqual({ "a writer": 4 });
  });
});