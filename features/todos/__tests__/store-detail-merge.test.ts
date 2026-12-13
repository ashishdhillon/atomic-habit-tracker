import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { reorderTodosAction, updateTodoAction } from "@/features/todos/actions";
import { useTodosSlice } from "@/features/todos/store";
import { testTodo } from "@/lib/test/fixtures";
import type { Todo } from "@/lib/types";

/**
 * A slow detail change (like a favourite) must not undo a newer drag: when its
 * answer (or failure) finally arrives it only touches the fields it was about.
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

const columnOrder = (todos: Todo[]) =>
  [...todos].sort((left, right) => left.position - right.position).map((todo) => todo.id);

/** A server answer the test releases by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe("todos store: a late detail change keeps a newer drag order", () => {
  const a = testTodo({ id: "a", position: 0 });
  const b = testTodo({ id: "b", position: 1 });

  beforeEach(() => {
    vi.mocked(updateTodoAction).mockReset();
    vi.mocked(reorderTodosAction).mockReset().mockResolvedValue({ ok: true, updated: 2 });
  });

  it("shows b, a after the favourite's answer arrives with a's old position", async () => {
    // Given: favouriting a is still waiting for the server
    const answer = deferred<Awaited<ReturnType<typeof updateTodoAction>>>();
    vi.mocked(updateTodoAction).mockReturnValue(answer.promise);
    const { result } = renderHook(() => useTodosSlice({ todos: [a, b] }, vi.fn()));
    let favourite!: Promise<boolean>;
    act(() => {
      favourite = result.current.updateTodo("a", { favorite: true });
    });

    // When: b is dragged above a, then the favourite answer comes back still holding position 0
    // (the drag waits for a's earlier favourite before it saves)
    let placed!: Promise<boolean>;
    act(() => {
      placed = result.current.placeTodo("b", null, ["b", "a"]);
    });
    await act(async () => {
      answer.resolve({ ok: true, todo: { ...a, favorite: true, position: 0 } });
      await favourite;
      await placed;
    });

    // Then: the screen matches the last saved order and a is favourited
    expect(columnOrder(result.current.todos)).toEqual(["b", "a"]);
    expect(vi.mocked(reorderTodosAction).mock.lastCall).toEqual([["b", "a"]]);
    expect(result.current.todos.find((todo) => todo.id === "a")?.favorite).toBe(true);
  });

  it("keeps b, a when the favourite fails while the drag waits to save", async () => {
    // Given: favouriting a is still waiting for the server
    const answer = deferred<Awaited<ReturnType<typeof updateTodoAction>>>();
    vi.mocked(updateTodoAction).mockReturnValue(answer.promise);
    const { result } = renderHook(() => useTodosSlice({ todos: [a, b] }, vi.fn()));
    let favourite!: Promise<boolean>;
    act(() => {
      favourite = result.current.updateTodo("a", { favorite: true });
    });

    // When: b is dragged above a, then the favourite fails
    let placed!: Promise<boolean>;
    act(() => {
      placed = result.current.placeTodo("b", null, ["b", "a"]);
    });
    await act(async () => {
      answer.reject(new Error("network down"));
      await favourite;
      await placed;
    });

    // Then: only the favourite is undone; the newer order stays
    expect(columnOrder(result.current.todos)).toEqual(["b", "a"]);
    expect(result.current.todos.find((todo) => todo.id === "a")?.favorite).toBe(false);
  });
});
