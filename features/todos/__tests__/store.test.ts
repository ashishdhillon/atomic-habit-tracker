import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  completeTodoAction,
  createTodoAction,
  deleteTodoAction,
  moveTodoAction,
  reopenTodoAction,
  updateTodoAction,
} from "@/features/todos/actions";
import { todayKey } from "@/lib/helpers";
import { useStore } from "@/lib/store";
import { makeLocalStorageMock } from "@/lib/store/__tests__/store-test-helpers";
import { testStoreSnapshot, testTodo } from "@/lib/test/fixtures";
import type { Todo } from "@/lib/types";

/**
 * Store-level tests for the todos slice: every mutation updates the screen
 * instantly, then either keeps the server's record or rolls back and explains
 * the refusal in a toast. The other features' actions are stubbed so only
 * the todos slice is exercised.
 */

vi.mock("@/features/habits/actions", () => ({
  createHabitAction: vi.fn(),
  deleteHabitAction: vi.fn(),
  logCheckInAction: vi.fn(async () => null),
  saveFormationVerdictAction: vi.fn(),
  toggleHabitAction: vi.fn(async () => null),
  updateHabitAction: vi.fn(async () => null),
}));
vi.mock("@/features/stacks/actions", () => ({ applyStackMutationAction: vi.fn() }));
vi.mock("@/features/reflection/actions", () => ({
  createJournalEntryAction: vi.fn(),
  markLessonReadAction: vi.fn(),
  saveIdentityAction: vi.fn(async (identity) => identity),
  saveWeeklyReviewAction: vi.fn(),
  updateJournalEntryAction: vi.fn(async () => null),
}));
vi.mock("@/features/settings/actions", () => ({ savePreferencesAction: vi.fn() }));
vi.mock("@/features/pet/actions", () => ({
  adoptPetAction: vi.fn(),
  buryPetAction: vi.fn(),
  deletePetAction: vi.fn(),
  feedPetAction: vi.fn(),
}));
vi.mock("@/features/todos/actions", () => ({
  createTodoAction: vi.fn(),
  updateTodoAction: vi.fn(),
  moveTodoAction: vi.fn(),
  completeTodoAction: vi.fn(),
  reopenTodoAction: vi.fn(),
  deleteTodoAction: vi.fn(),
}));

/** Render the real store with the given todos already loaded. */
function renderStore(todos: Todo[] = []) {
  return renderHook(() => useStore(testStoreSnapshot({ todos })));
}

/** A promise the test resolves by hand, to observe the optimistic state. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** `count` open todos, the first `recurring` of them repeating daily. */
function openTodos(count: number, recurring = 0): Todo[] {
  return Array.from({ length: count }, (_, index) =>
    testTodo({ id: `todo_${index}`, position: index, recurrence: index < recurring ? { kind: "daily" } : null, dueDate: index < recurring ? "2030-01-01" : null }),
  );
}

describe("todos store slice", () => {
  beforeEach(() => {
    Object.defineProperty(window, "localStorage", { configurable: true, value: makeLocalStorageMock() });
    vi.clearAllMocks();
  });

  describe("createTodo", () => {
    it("shows the new todo instantly under a temporary id, then swaps in the server id", async () => {
      // Given: an empty list and a server answer we release by hand
      const pending = deferred<Awaited<ReturnType<typeof createTodoAction>>>();
      vi.mocked(createTodoAction).mockReturnValue(pending.promise);
      const { result } = renderStore();

      // When: the user adds a todo
      let saved!: Promise<boolean>;
      act(() => {
        saved = result.current.createTodo({ title: "  Book dentist  " });
      });

      // Then: it appears straight away with a temporary id and trimmed title
      expect(result.current.todos).toHaveLength(1);
      expect(result.current.todos[0].id).toMatch(/^temp-/);
      expect(result.current.todos[0].title).toBe("Book dentist");

      // When: the server saves it
      await act(async () => {
        pending.resolve({ ok: true, todo: testTodo({ id: "todo_server", title: "Book dentist" }) });
        await saved;
      });

      // Then: the temporary row is replaced by the saved one (no duplicate)
      expect(result.current.todos.map((todo) => todo.id)).toEqual(["todo_server"]);
      await expect(saved).resolves.toBe(true);
    });

    it.each([
      ["open_cap", /at most 50 open todos/],
      ["recurring_cap", /at most 10 recurring todos/],
      ["invalid_habit", /linked habits no longer exists/],
    ] as const)("rolls back and explains a %s refusal", async (reason, message) => {
      // Given: the server refuses the create with a reason code
      vi.mocked(createTodoAction).mockResolvedValue({ ok: false, reason });
      const { result } = renderStore();

      // When: the user adds a todo
      let ok = true;
      await act(async () => {
        ok = await result.current.createTodo({ title: "Plan week" });
      });

      // Then: the stand-in is removed and a friendly toast explains why
      expect(ok).toBe(false);
      expect(result.current.todos).toEqual([]);
      expect(result.current.toast?.msg).toBe("Couldn't add todo");
      expect(result.current.toast?.sub).toMatch(message);
    });

    it("rolls back and shows the error when the server call throws", async () => {
      // Given: the network fails
      vi.mocked(createTodoAction).mockRejectedValue(new Error("Network down"));
      const { result } = renderStore([testTodo({ id: "todo_a" })]);

      // When: the user adds a todo
      await act(async () => {
        await result.current.createTodo({ title: "Plan week" });
      });

      // Then: only the original todo remains and the error is shown
      expect(result.current.todos.map((todo) => todo.id)).toEqual(["todo_a"]);
      expect(result.current.toast).toMatchObject({ msg: "Couldn't add todo", sub: "Network down" });
    });

    it("blocks the 51st open todo without calling the server", async () => {
      // Given: 50 open todos already
      const { result } = renderStore(openTodos(50));

      // When: the user tries to add one more
      let ok = true;
      await act(async () => {
        ok = await result.current.createTodo({ title: "One too many" });
      });

      // Then: nothing is added, the server is never asked, and the cap is explained
      expect(ok).toBe(false);
      expect(createTodoAction).not.toHaveBeenCalled();
      expect(result.current.todos).toHaveLength(50);
      expect(result.current.toast?.sub).toMatch(/at most 50 open todos/);
    });

    it("blocks an 11th recurring todo but still allows a one-off todo", async () => {
      // Given: 10 open recurring todos
      vi.mocked(createTodoAction).mockResolvedValue({ ok: true, todo: testTodo({ id: "todo_new" }) });
      const { result } = renderStore(openTodos(10, 10));

      // When: the user adds a recurring todo, then a one-off todo
      await act(async () => {
        await result.current.createTodo({ title: "Water plants", dueDate: "2030-01-02", recurrence: { kind: "daily" } });
      });
      expect(result.current.toast?.sub).toMatch(/at most 10 recurring/);
      await act(async () => {
        await result.current.createTodo({ title: "Call mum" });
      });

      // Then: only the one-off reached the server
      expect(createTodoAction).toHaveBeenCalledTimes(1);
      expect(createTodoAction).toHaveBeenCalledWith({ title: "Call mum", requestId: expect.any(String) });
    });
  });

  describe("updateTodo", () => {
    it("applies the edit instantly and keeps the server's record", async () => {
      // Given: a todo the server will save with a new title
      const original = testTodo({ id: "todo_a", title: "Old", favorite: false });
      vi.mocked(updateTodoAction).mockResolvedValue({ ok: true, todo: { ...original, title: "New", favorite: true } });
      const { result } = renderStore([original]);

      // When: the user favourites and renames it
      await act(async () => {
        await result.current.updateTodo("todo_a", { title: "New", favorite: true });
      });

      // Then: the server record is shown
      expect(result.current.todos[0]).toMatchObject({ title: "New", favorite: true });
      expect(updateTodoAction).toHaveBeenCalledWith("todo_a", { title: "New", favorite: true });
    });

    it.each([
      ["not_found", /no longer exists/],
      ["recurrence_needs_due_date", /needs a due date/],
    ] as const)("rolls back the edit on a %s refusal", async (reason, message) => {
      // Given: the server refuses the edit
      const original = testTodo({ id: "todo_a", title: "Old" });
      vi.mocked(updateTodoAction).mockResolvedValue({ ok: false, reason });
      const { result } = renderStore([original]);

      // When: the user renames it
      await act(async () => {
        await result.current.updateTodo("todo_a", { title: "New" });
      });

      // Then: the old title is back and the reason is explained
      expect(result.current.todos[0]).toEqual(original);
      expect(result.current.toast).toMatchObject({ msg: "Couldn't save todo" });
      expect(result.current.toast?.sub).toMatch(message);
    });

    it("blocks turning a todo into an 11th recurring one without calling the server", async () => {
      // Given: 10 recurring todos plus one plain todo
      const plain = testTodo({ id: "todo_plain", dueDate: "2030-01-01" });
      const { result } = renderStore([...openTodos(10, 10), plain]);

      // When: the user makes the plain todo repeat
      await act(async () => {
        await result.current.updateTodo("todo_plain", { recurrence: { kind: "daily" } });
      });

      // Then: the server is not asked and the todo is unchanged
      expect(updateTodoAction).not.toHaveBeenCalled();
      expect(result.current.todos.find((todo) => todo.id === "todo_plain")?.recurrence).toBeNull();
    });
  });

  describe("moveTodo", () => {
    it("moves the todo instantly, then keeps the server's position", async () => {
      // Given: a to-do todo and a server answer we release by hand
      const pending = deferred<Awaited<ReturnType<typeof moveTodoAction>>>();
      vi.mocked(moveTodoAction).mockReturnValue(pending.promise);
      const original = testTodo({ id: "todo_a", status: "todo", position: 0 });
      const { result } = renderStore([original]);

      // When: the user drags it to Doing
      let moved!: Promise<boolean>;
      act(() => {
        moved = result.current.moveTodo("todo_a", { status: "doing", position: 2 });
      });

      // Then: it is in Doing at once
      expect(result.current.todos[0]).toMatchObject({ status: "doing", position: 2 });

      // When: the server saves it at position 1
      await act(async () => {
        pending.resolve({ ok: true, todo: { ...original, status: "doing", position: 1 }, next: null, removedNextId: null });
        await moved;
      });

      // Then: the server's record wins
      expect(result.current.todos[0]).toMatchObject({ status: "doing", position: 1 });
    });

    it("rolls back a move when the server throws", async () => {
      // Given: a server that rejects
      vi.mocked(moveTodoAction).mockRejectedValue(new Error("Timeout"));
      const original = testTodo({ id: "todo_a", status: "todo" });
      const { result } = renderStore([original]);

      // When: the user moves it to Doing
      await act(async () => {
        await result.current.moveTodo("todo_a", { status: "doing" });
      });

      // Then: it is back in To do with an error toast
      expect(result.current.todos[0]).toEqual(original);
      expect(result.current.toast).toMatchObject({ msg: "Couldn't move todo", sub: "Timeout" });
    });

    it("sets the due date and week from a week-view drop", async () => {
      // Given: a todo with no date
      const original = testTodo({ id: "todo_a" });
      vi.mocked(moveTodoAction).mockResolvedValue({
        ok: true,
        todo: { ...original, dueDate: null, weekOf: "2030-01-07" },
        next: null,
        removedNextId: null,
      });
      const { result } = renderStore([original]);

      // When: it is dropped on the "This week" lane
      await act(async () => {
        await result.current.moveTodo("todo_a", { dueDate: null, weekOf: "2030-01-07" });
      });

      // Then: the week is stored
      expect(result.current.todos[0].weekOf).toBe("2030-01-07");
      // And: the browser's own today travels with the move, for a possible completion day
      expect(moveTodoAction).toHaveBeenCalledWith("todo_a", { dueDate: null, weekOf: "2030-01-07" }, todayKey());
    });
  });

  describe("completeTodo and reopenTodo", () => {
    it("completes a recurring todo and adds the next occurrence from the server", async () => {
      // Given: a daily todo the server completes, generating tomorrow's copy
      const daily = testTodo({ id: "todo_a", dueDate: "2030-01-01", recurrence: { kind: "daily" } });
      const next = testTodo({ id: "todo_next", dueDate: "2030-01-02", recurrence: { kind: "daily" }, generatedFromId: "todo_a" });
      vi.mocked(completeTodoAction).mockResolvedValue({
        ok: true,
        todo: { ...daily, status: "done", completedOn: "2030-01-01" },
        next,
      });
      const { result } = renderStore([daily]);

      // When: the user ticks it
      await act(async () => {
        await result.current.completeTodo("todo_a");
      });

      // Then: it is done and the next occurrence appears
      expect(result.current.todos.find((todo) => todo.id === "todo_a")?.status).toBe("done");
      // And: the server is told the browser's own day, so it records the same completion day
      expect(completeTodoAction).toHaveBeenCalledWith("todo_a", todayKey());
      expect(result.current.todos.find((todo) => todo.id === "todo_next")).toEqual(next);
    });

    it("rolls back a completion when the todo no longer exists", async () => {
      // Given: the server cannot find the todo
      const original = testTodo({ id: "todo_a" });
      vi.mocked(completeTodoAction).mockResolvedValue({ ok: false, reason: "not_found" });
      const { result } = renderStore([original]);

      // When: the user ticks it
      await act(async () => {
        await result.current.completeTodo("todo_a");
      });

      // Then: it is open again and the toast says why
      expect(result.current.todos[0]).toEqual(original);
      expect(result.current.toast).toMatchObject({ msg: "Couldn't complete todo" });
      expect(result.current.toast?.sub).toMatch(/no longer exists/);
    });

    it("reopens a done todo and removes the occurrence the server deleted", async () => {
      // Given: a done recurring todo and its generated successor
      const done = testTodo({ id: "todo_a", status: "done", completedOn: "2030-01-01", dueDate: "2030-01-01", recurrence: { kind: "daily" } });
      const successor = testTodo({ id: "todo_next", generatedFromId: "todo_a", dueDate: "2030-01-02", recurrence: { kind: "daily" } });
      vi.mocked(reopenTodoAction).mockResolvedValue({
        ok: true,
        todo: { ...done, status: "todo", completedOn: null },
        removedNextId: "todo_next",
      });
      const { result } = renderStore([done, successor]);

      // When: the user unticks it
      await act(async () => {
        await result.current.reopenTodo("todo_a");
      });

      // Then: it is open and the successor is gone
      expect(result.current.todos.map((todo) => todo.id)).toEqual(["todo_a"]);
      expect(result.current.todos[0]).toMatchObject({ status: "todo", completedOn: null });
      expect(reopenTodoAction).toHaveBeenCalledWith("todo_a", "todo");
    });

    it("rolls back a reopen refused by the open cap", async () => {
      // Given: the server says the open cap is full
      const done = testTodo({ id: "todo_a", status: "done", completedOn: "2030-01-01" });
      vi.mocked(reopenTodoAction).mockResolvedValue({ ok: false, reason: "open_cap" });
      const { result } = renderStore([done]);

      // When: the user reopens it
      await act(async () => {
        await result.current.reopenTodo("todo_a", "doing");
      });

      // Then: it stays done and the cap is explained
      expect(result.current.todos[0]).toEqual(done);
      expect(result.current.toast?.sub).toMatch(/at most 50 open todos/);
    });
  });

  describe("deleteTodo", () => {
    it("removes the todo and keeps it removed when the server agrees", async () => {
      // Given: two todos
      vi.mocked(deleteTodoAction).mockResolvedValue({ ok: true, id: "todo_a" });
      const { result } = renderStore([testTodo({ id: "todo_a" }), testTodo({ id: "todo_b" })]);

      // When: the user deletes the first
      await act(async () => {
        await result.current.deleteTodo("todo_a");
      });

      // Then: only the second remains
      expect(result.current.todos.map((todo) => todo.id)).toEqual(["todo_b"]);
    });

    it("puts the todo back in the same place when the delete fails", async () => {
      // Given: three todos and a failing server
      vi.mocked(deleteTodoAction).mockRejectedValue(new Error("Offline"));
      const todos = [testTodo({ id: "todo_a" }), testTodo({ id: "todo_b" }), testTodo({ id: "todo_c" })];
      const { result } = renderStore(todos);

      // When: the user deletes the middle one
      await act(async () => {
        await result.current.deleteTodo("todo_b");
      });

      // Then: it is restored at its old index with an error toast
      expect(result.current.todos.map((todo) => todo.id)).toEqual(["todo_a", "todo_b", "todo_c"]);
      expect(result.current.toast).toMatchObject({ msg: "Couldn't delete todo", sub: "Offline" });
    });
  });
});
