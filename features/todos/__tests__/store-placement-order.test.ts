import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { deleteTodoAction, moveTodoAction, reopenTodoAction, reorderTodosAction } from "@/features/todos/actions";
import { useTodosSlice } from "@/features/todos/store";
import { testTodo } from "@/lib/test/fixtures";

/**
 * A Board/Week placement keeps its place in line for each card it touches: a
 * tick or untick made after it is saved after it, so the user's last action wins.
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

describe("todos store: placements and later ticks keep the user's order", () => {
  beforeEach(() => {
    vi.mocked(moveTodoAction).mockReset();
    vi.mocked(reopenTodoAction).mockReset();
    vi.mocked(reorderTodosAction).mockReset().mockResolvedValue({ ok: true, updated: 2 });
  });

  it("saves an untick made after a queued move to Doing last, and shows To do", async () => {
    // Given: a To do reorder is still saving, and c is done
    const x = testTodo({ id: "x", position: 0 });
    const y = testTodo({ id: "y", position: 1 });
    const c = testTodo({ id: "c", status: "done", completedOn: "2026-12-01" });
    const { result } = renderHook(() => useTodosSlice({ todos: [x, y, c] }, vi.fn()));
    let finishReorder!: (value: { ok: true; updated: number }) => void;
    vi.mocked(reorderTodosAction).mockReturnValueOnce(new Promise((resolve) => (finishReorder = resolve)));
    vi.mocked(moveTodoAction).mockResolvedValue({ ok: true, todo: { ...c, status: "doing", completedOn: null, position: 0 }, next: null, removedNextId: null });
    vi.mocked(reopenTodoAction).mockResolvedValue({ ok: true, todo: { ...c, status: "todo", completedOn: null }, removedNextId: null });

    // When: y is dropped above x, c is dragged into Doing (queued), then c is unticked back to To do
    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    let untick!: Promise<boolean>;
    await act(async () => {
      first = result.current.placeTodo("y", null, ["y", "x"]);
    });
    await act(async () => {
      second = result.current.placeTodo("c", { status: "doing" }, ["c"]);
    });
    await act(async () => {
      untick = result.current.reopenTodo("c", "todo");
    });
    await act(async () => {
      finishReorder({ ok: true, updated: 2 });
      await Promise.all([first, second, untick]);
    });

    // Then: the untick is the last write and c is shown in To do
    expect(vi.mocked(moveTodoAction).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(reopenTodoAction).mock.invocationCallOrder[0],
    );
    expect(result.current.todos.find((todo) => todo.id === "c")?.status).toBe("todo");
  });

  it("puts a card back at its saved place when its drag and its delete both fail", async () => {
    // Given: a, b, c saved at 0, 1, 2; the reorder and the delete will both fail
    const todos = ["a", "b", "c"].map((id, position) => testTodo({ id, position }));
    const { result } = renderHook(() => useTodosSlice({ todos }, vi.fn()));
    let failReorder!: (error: Error) => void;
    vi.mocked(reorderTodosAction).mockReturnValueOnce(new Promise((_, reject) => (failReorder = reject)));
    vi.mocked(deleteTodoAction).mockRejectedValue(new Error("offline"));

    // When: c is dragged above a, then deleted while the new order is still saving
    let placed!: Promise<boolean>;
    let deleted!: Promise<boolean>;
    await act(async () => {
      placed = result.current.placeTodo("c", null, ["c", "a", "b"]);
    });
    await act(async () => {
      deleted = result.current.deleteTodo("c");
    });
    await act(async () => {
      failReorder(new Error("offline"));
      await Promise.all([placed, deleted]);
    });

    // Then: c is back at its saved position and the list reads a, b, c
    expect(result.current.todos.find((todo) => todo.id === "c")?.position).toBe(2);
    const order = [...result.current.todos].sort((left, right) => left.position - right.position).map((todo) => todo.id);
    expect(order).toEqual(["a", "b", "c"]);
  });
});