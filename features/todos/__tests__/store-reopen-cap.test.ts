import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { moveTodoAction, reopenTodoAction } from "@/features/todos/actions";
import { useTodosSlice } from "@/features/todos/store";
import { testTodo } from "@/lib/test/fixtures";
import type { Todo } from "@/lib/types";

/**
 * Reopening a done recurring todo deletes its still-open next occurrence on
 * the server, so the reopen frees as many slots as it takes. The early "cap
 * full" check in the browser must not count that copy.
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

const done = testTodo({ id: "todo_a", status: "done", completedOn: "2030-01-01", dueDate: "2030-01-01", recurrence: { kind: "daily" } });
const successor = testTodo({ id: "todo_next", generatedFromId: "todo_a", dueDate: "2030-01-02", recurrence: { kind: "daily" } });

/** `count` plain open todos. */
function fillers(count: number): Todo[] {
  return Array.from({ length: count }, (_, index) => testTodo({ id: `filler_${index}`, position: index }));
}

const showToast = vi.fn();

function renderSlice(todos: Todo[]) {
  return renderHook(() => useTodosSlice({ todos }, showToast));
}

describe("todos store: cap check when reopening", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(reopenTodoAction).mockResolvedValue({ ok: true, todo: { ...done, status: "todo", completedOn: null }, removedNextId: "todo_next" });
    vi.mocked(moveTodoAction).mockResolvedValue({ ok: true, todo: { ...done, status: "doing", completedOn: null }, next: null, removedNextId: "todo_next" });
  });

  it("allows reopening at 50 open todos when one of them is this todo's open next occurrence", async () => {
    // Given: 49 open todos plus the open successor (50 open) and the done original
    const { result } = renderSlice([...fillers(49), successor, done]);

    // When: the user unticks the done original
    await act(async () => {
      await result.current.reopenTodo("todo_a");
    });

    // Then: the server is asked, because the successor's slot is freed
    expect(reopenTodoAction).toHaveBeenCalledWith("todo_a", "todo");
    expect(result.current.todos.find((todo) => todo.id === "todo_a")?.status).toBe("todo");
  });

  it("allows moving the card out of Done at 50 open todos when its open next occurrence frees a slot", async () => {
    // Given: the same full list
    const { result } = renderSlice([...fillers(49), successor, done]);

    // When: the card is moved from Done to Doing on the board
    await act(async () => {
      await result.current.moveTodo("todo_a", { status: "doing" });
    });

    // Then: the move reaches the server
    expect(moveTodoAction).toHaveBeenCalled();
  });

  it("still blocks reopening at 50 open todos when there is no open next occurrence", async () => {
    // Given: 50 unrelated open todos and a done todo
    const { result } = renderSlice([...fillers(50), done]);

    // When: the user unticks it
    await act(async () => {
      await result.current.reopenTodo("todo_a");
    });

    // Then: nothing is sent and the cap is explained
    expect(reopenTodoAction).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith("Couldn't reopen todo", expect.stringMatching(/at most 50 open todos/));
  });

  it("still blocks the board move at 50 open todos when there is no open next occurrence", async () => {
    // Given: 50 unrelated open todos and a done todo
    const { result } = renderSlice([...fillers(50), done]);

    // When: the card is dragged out of Done
    await act(async () => {
      await result.current.moveTodo("todo_a", { status: "doing" });
    });

    // Then: nothing is sent
    expect(moveTodoAction).not.toHaveBeenCalled();
  });
});