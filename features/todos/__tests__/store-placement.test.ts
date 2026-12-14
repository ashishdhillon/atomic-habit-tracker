import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { moveTodoAction, reorderTodosAction } from "@/features/todos/actions";
import { useTodosSlice } from "@/features/todos/store";
import { testTodo } from "@/lib/test/fixtures";
import type { Todo } from "@/lib/types";

/**
 * Placing a card on the Board/Week: the column is renumbered on screen at
 * once, the column change (if any) is saved, then the new order.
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

function renderSlice(todos: Todo[]) {
  return renderHook(() => useTodosSlice({ todos }, vi.fn()));
}

/** The ids of `status` todos sorted by position, as the board shows them. */
const columnOrder = (todos: Todo[], status: Todo["status"]) =>
  todos
    .filter((todo) => todo.status === status)
    .sort((left, right) => left.position - right.position)
    .map((todo) => todo.id);

describe("todos store: placing a card", () => {
  beforeEach(() => {
    vi.mocked(moveTodoAction).mockReset();
    vi.mocked(reorderTodosAction).mockReset().mockResolvedValue({ ok: true, updated: 3 });
  });

  it("reorders within a column without a move and shows c, a, b straight away", async () => {
    // Given: a, b, c all stored at position 0
    const { result } = renderSlice(["a", "b", "c"].map((id) => testTodo({ id, position: 0 })));

    // When: c is dropped above a
    await act(() => result.current.placeTodo("c", null, ["c", "a", "b"]));

    // Then: the column reads c, a, b, only the order is saved, and nothing is "moved"
    expect(columnOrder(result.current.todos, "todo")).toEqual(["c", "a", "b"]);
    expect(reorderTodosAction).toHaveBeenCalledWith(["c", "a", "b"]);
    expect(moveTodoAction).not.toHaveBeenCalled();
  });

  it("saves no order and puts the cards back when the edit it waits for fails", async () => {
    // Given: a, b, c at 0, 1, 2, and a related date edit that will fail
    const { result } = renderSlice(["a", "b", "c"].map((id, position) => testTodo({ id, position })));

    // When: c is placed above a, gated on that edit
    let placed: boolean | undefined;
    await act(async () => {
      placed = await result.current.placeTodo("c", null, ["c", "a", "b"], Promise.resolve(false));
    });

    // Then: nothing is saved and the column reads a, b, c again
    expect(placed).toBe(false);
    expect(reorderTodosAction).not.toHaveBeenCalled();
    expect(columnOrder(result.current.todos, "todo")).toEqual(["a", "b", "c"]);
  });

  it("saves the column change first, then the order", async () => {
    // Given: a in To do and d in Doing
    const a = testTodo({ id: "a" });
    const d = testTodo({ id: "d", status: "doing", position: 4 });
    const { result } = renderSlice([a, d]);
    vi.mocked(moveTodoAction).mockResolvedValue({ ok: true, todo: { ...a, status: "doing", position: 0 }, next: null, removedNextId: null });

    // When: a is dropped above d
    await act(() => result.current.placeTodo("a", { status: "doing" }, ["a", "d"]));

    // Then: the move carries a's new slot and runs before the reorder; Doing reads a, d
    expect(moveTodoAction).toHaveBeenCalledWith("a", { status: "doing", position: 0 }, expect.any(String));
    expect(vi.mocked(moveTodoAction).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(reorderTodosAction).mock.invocationCallOrder[0],
    );
    expect(columnOrder(result.current.todos, "doing")).toEqual(["a", "d"]);
  });

  it("puts every card back and skips the reorder when the move is refused", async () => {
    // Given: the server refuses the move
    const { result } = renderSlice([testTodo({ id: "a", position: 0 }), testTodo({ id: "d", status: "doing", position: 4 })]);
    vi.mocked(moveTodoAction).mockResolvedValue({ ok: false, reason: "not_found" });

    // When
    let placed: boolean | undefined;
    await act(async () => {
      placed = await result.current.placeTodo("a", { status: "doing" }, ["a", "d"]);
    });

    // Then: original statuses and positions are back
    expect(placed).toBe(false);
    expect(result.current.todos).toEqual([
      expect.objectContaining({ id: "a", status: "todo", position: 0 }),
      expect.objectContaining({ id: "d", status: "doing", position: 4 }),
    ]);
    expect(reorderTodosAction).not.toHaveBeenCalled();
  });
  it("only completes a card dropped into Done, without renumbering the Done history", async () => {
    // Given: an open card and two done cards
    const a = testTodo({ id: "a" });
    const done = [testTodo({ id: "x", status: "done", completedOn: "2030-01-01" }), testTodo({ id: "y", status: "done", completedOn: "2030-01-02" })];
    const { result } = renderSlice([a, ...done]);
    vi.mocked(moveTodoAction).mockResolvedValue({ ok: true, todo: { ...a, status: "done", completedOn: "2030-01-09" }, next: null, removedNextId: null });

    // When: a is dropped at the top of Done
    let placed: boolean | undefined;
    await act(async () => {
      placed = await result.current.placeTodo("a", { status: "done" }, ["a", "x", "y"]);
    });

    // Then: it is completed with no position and no order is saved
    expect(placed).toBe(true);
    expect(moveTodoAction).toHaveBeenCalledWith("a", { status: "done" }, expect.any(String));
    expect(reorderTodosAction).not.toHaveBeenCalled();
  });

  it("does nothing when a card is dragged around inside Done", async () => {
    // Given: two done cards
    const todos = [testTodo({ id: "x", status: "done", position: 0 }), testTodo({ id: "y", status: "done", position: 1 })];
    const { result } = renderSlice(todos);

    // When: y is dropped above x
    await act(() => result.current.placeTodo("y", null, ["y", "x"]));

    // Then: nothing is saved and the cards keep their positions
    expect(moveTodoAction).not.toHaveBeenCalled();
    expect(reorderTodosAction).not.toHaveBeenCalled();
    expect(result.current.todos).toEqual(todos);
  });

  it("leaves done cards out of a Week day's new order", async () => {
    // Given: a day column holding an open card and a done card
    const todos = [testTodo({ id: "a", position: 0 }), testTodo({ id: "x", status: "done", position: 1 }), testTodo({ id: "b", position: 2 })];
    const { result } = renderSlice(todos);

    // When: b is dropped at the top of that day
    await act(() => result.current.placeTodo("b", null, ["b", "a", "x"]));

    // Then: only the open cards are renumbered
    expect(reorderTodosAction).toHaveBeenCalledWith(["b", "a"]);
  });

  it("saves a quick second drag last, so an older order never overwrites it", async () => {
    // Given: a in Doing, d in To do, and a's move to To do will be slow to save
    const a = testTodo({ id: "a", status: "doing" });
    const d = testTodo({ id: "d" });
    let finishMove!: (value: Awaited<ReturnType<typeof moveTodoAction>>) => void;
    vi.mocked(moveTodoAction).mockReturnValue(new Promise((resolve) => (finishMove = resolve)));
    const { result } = renderSlice([a, d]);

    // When: a is dropped above d (still saving), then d is dragged back above a
    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    await act(async () => {
      first = result.current.placeTodo("a", { status: "todo" }, ["a", "d"]);
    });
    await act(async () => {
      second = result.current.placeTodo("d", null, ["d", "a"]);
    });
    expect(columnOrder(result.current.todos, "todo")).toEqual(["d", "a"]);
    await act(async () => {
      finishMove({ ok: true, todo: { ...a, status: "todo", position: 0 }, next: null, removedNextId: null });
      await first;
      await second;
    });

    // Then: the screen and the last saved order both read d, a
    expect(columnOrder(result.current.todos, "todo")).toEqual(["d", "a"]);
    expect(vi.mocked(reorderTodosAction).mock.calls.at(-1)?.[0]).toEqual(["d", "a"]);
    expect(vi.mocked(reorderTodosAction).mock.calls.every(([ids]) => ids.join() === "d,a")).toBe(true);
  });

  describe("when a reorder fails while another is waiting", () => {
    /** To do holds a, b, c and Doing holds d, e, each in that order. */
    const board = () => [
      ...["a", "b", "c"].map((id, position) => testTodo({ id, position })),
      ...["d", "e"].map((id, position) => testTodo({ id, status: "doing", position })),
    ];

    it("puts the failed column back even when the waiting one is a different column", async () => {
      // Given: the To do reorder will fail slowly; the Doing reorder will succeed
      let failFirst!: (error: Error) => void;
      vi.mocked(reorderTodosAction).mockReturnValueOnce(new Promise((_, reject) => (failFirst = reject)));
      const { result } = renderSlice(board());

      // When: c is dropped above a, then (while that saves) e is dropped above d
      let first!: Promise<boolean>;
      let second!: Promise<boolean>;
      await act(async () => {
        first = result.current.placeTodo("c", null, ["c", "a", "b"]);
      });
      await act(async () => {
        second = result.current.placeTodo("e", null, ["e", "d"]);
      });
      await act(async () => {
        failFirst(new Error("offline"));
        await first;
        await second;
      });

      // Then: To do is back to its saved order and Doing keeps its new one
      expect(columnOrder(result.current.todos, "todo")).toEqual(["a", "b", "c"]);
      expect(columnOrder(result.current.todos, "doing")).toEqual(["e", "d"]);
      expect(vi.mocked(reorderTodosAction).mock.calls.at(-1)?.[0]).toEqual(["e", "d"]);
    });

    it("keeps a newer drop on the same column, which saves the order on screen", async () => {
      // Given: the first To do reorder will fail slowly
      let failFirst!: (error: Error) => void;
      vi.mocked(reorderTodosAction).mockReturnValueOnce(new Promise((_, reject) => (failFirst = reject)));
      const { result } = renderSlice(board());

      // When: c is dropped above a, then b is dropped at the very top
      let first!: Promise<boolean>;
      let second!: Promise<boolean>;
      await act(async () => {
        first = result.current.placeTodo("c", null, ["c", "a", "b"]);
      });
      await act(async () => {
        second = result.current.placeTodo("b", null, ["b", "c", "a"]);
      });
      await act(async () => {
        failFirst(new Error("offline"));
        await first;
        await second;
      });

      // Then: the newer drop stays on screen and is what gets saved
      expect(columnOrder(result.current.todos, "todo")).toEqual(["b", "c", "a"]);
      expect(vi.mocked(reorderTodosAction).mock.calls.at(-1)?.[0]).toEqual(["b", "c", "a"]);
    });
  });

  it("keeps a saved column move when the reorders after it fail", async () => {
    // Given: a (To do, position 5) and d (Doing); the move will save but every reorder will fail
    const a = testTodo({ id: "a", position: 5 });
    const d = testTodo({ id: "d", status: "doing", position: 0 });
    const { result } = renderSlice([a, d]);
    vi.mocked(moveTodoAction).mockResolvedValue({ ok: true, todo: { ...a, status: "doing", position: 0 }, next: null, removedNextId: null });
    let failFirst!: (error: Error) => void;
    vi.mocked(reorderTodosAction)
      .mockReturnValueOnce(new Promise((_, reject) => (failFirst = reject)))
      .mockRejectedValueOnce(new Error("offline"));

    // When: a is moved above d, then (while that saves) d is dropped above a; both reorders fail
    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    await act(async () => {
      first = result.current.placeTodo("a", { status: "doing" }, ["a", "d"]);
    });
    await act(async () => {
      second = result.current.placeTodo("d", null, ["d", "a"]);
    });
    await act(async () => {
      failFirst(new Error("offline"));
      await first;
      await second;
    });

    // Then: a stays in Doing at the position the server saved for the move
    const saved = result.current.todos.find((todo) => todo.id === "a");
    expect(saved?.status).toBe("doing");
    expect(saved?.position).toBe(0);
  });
});