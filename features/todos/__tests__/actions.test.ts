import { ZodError } from "zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { todayKey } from "@/lib/helpers";
import { testTodo } from "@/lib/test/fixtures";

// ---------------------------------------------------------------------------
// Mocks — hoisted so they exist before the actions module imports them.
// The real action code and Zod contracts run; only auth, cache and the
// repositories are replaced.
// ---------------------------------------------------------------------------
const mocks = vi.hoisted(() => ({
  requireUserId: vi.fn(),
  revalidatePath: vi.fn(),
  createTodo: vi.fn(),
  updateTodo: vi.fn(),
  moveTodo: vi.fn(),
  completeTodo: vi.fn(),
  reopenTodo: vi.fn(),
  deleteTodo: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/auth/session", () => ({ requireUserId: mocks.requireUserId }));
vi.mock("@/features/todos/server", () => ({
  createTodo: mocks.createTodo,
  updateTodo: mocks.updateTodo,
  moveTodo: mocks.moveTodo,
  completeTodo: mocks.completeTodo,
  reopenTodo: mocks.reopenTodo,
  deleteTodo: mocks.deleteTodo,
}));

const repositoryMocks = [mocks.createTodo, mocks.updateTodo, mocks.moveTodo, mocks.completeTodo, mocks.reopenTodo, mocks.deleteTodo];
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

describe("todo server actions", () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.requireUserId.mockResolvedValue("user_1");
  });

  describe("when the visitor is not signed in", () => {
    it("rejects every action without touching the repositories", async () => {
      // Given: no signed-in user
      mocks.requireUserId.mockRejectedValue(new Error("Unauthorized"));
      const actions = await import("@/features/todos/actions");

      // When: each action is called
      const calls = [
        actions.createTodoAction({ title: "Lay out kit" }),
        actions.updateTodoAction("todo_1", { title: "Renamed" }),
        actions.moveTodoAction("todo_1", { status: "doing" }),
        actions.completeTodoAction("todo_1"),
        actions.reopenTodoAction("todo_1"),
        actions.deleteTodoAction("todo_1"),
      ];

      // Then: all reject and nothing is read or written
      for (const call of calls) await expect(call).rejects.toThrow("Unauthorized");
      for (const repo of repositoryMocks) expect(repo).not.toHaveBeenCalled();
      expect(mocks.revalidatePath).not.toHaveBeenCalled();
    });
  });

  describe("when the input is invalid", () => {
    it("throws a validation error for a blank title and saves nothing", async () => {
      // Given: a signed-in user
      const { createTodoAction } = await import("@/features/todos/actions");
      // When / Then: a whitespace-only title is rejected before the repository is called
      await expect(createTodoAction({ title: "   " })).rejects.toBeInstanceOf(ZodError);
      expect(mocks.createTodo).not.toHaveBeenCalled();
    });

    it("throws for a recurring todo without a due date", async () => {
      // Given / When / Then: recurrence without a date never reaches the database
      const { createTodoAction } = await import("@/features/todos/actions");
      await expect(createTodoAction({ title: "Water plants", recurrence: { kind: "daily" } })).rejects.toBeInstanceOf(ZodError);
      expect(mocks.createTodo).not.toHaveBeenCalled();
    });

    it("throws for an empty todo id, a bad move or reopening into Done", async () => {
      // Given: a signed-in user
      const { deleteTodoAction, moveTodoAction, reopenTodoAction } = await import("@/features/todos/actions");
      // When / Then: each malformed call is rejected
      await expect(deleteTodoAction("")).rejects.toBeInstanceOf(ZodError);
      await expect(moveTodoAction("todo_1", { weekOf: "2030-01-09" })).rejects.toBeInstanceOf(ZodError);
      await expect(reopenTodoAction("todo_1", "done" as never)).rejects.toBeInstanceOf(ZodError);
      for (const repo of repositoryMocks) expect(repo).not.toHaveBeenCalled();
    });
  });

  describe("when the repository refuses", () => {
    it("passes the cap reason back to the browser and does not refresh the page", async () => {
      // Given: the user already has 50 open todos
      mocks.createTodo.mockResolvedValue({ ok: false, reason: "open_cap" });
      const { createTodoAction } = await import("@/features/todos/actions");

      // When: they add another
      const result = await createTodoAction({ title: "One too many" });

      // Then: the refusal reason is returned unchanged
      expect(result).toEqual({ ok: false, reason: "open_cap" });
      expect(mocks.revalidatePath).not.toHaveBeenCalled();
    });

    it("passes a not-found result back for another user's todo", async () => {
      // Given: the repository cannot find the todo for this user
      mocks.deleteTodo.mockResolvedValue({ ok: false, reason: "not_found" });
      const { deleteTodoAction } = await import("@/features/todos/actions");
      // When / Then: the action reports not found
      expect(await deleteTodoAction("theirs")).toEqual({ ok: false, reason: "not_found" });
    });
  });

  describe("on success", () => {
    it("creates the todo for the signed-in user and refreshes /todos", async () => {
      // Given: the repository saves the todo
      const todo = testTodo();
      mocks.createTodo.mockResolvedValue({ ok: true, todo });
      const { createTodoAction } = await import("@/features/todos/actions");

      // When: a todo is created
      const result = await createTodoAction({ title: "  Lay out running kit " });

      // Then: the validated, trimmed input is saved for that user and the page refreshes
      expect(result).toEqual({ ok: true, todo });
      expect(mocks.createTodo).toHaveBeenCalledWith("user_1", expect.objectContaining({ title: "Lay out running kit", status: "todo" }));
      expect(mocks.revalidatePath).toHaveBeenCalledWith("/todos");
    });

    it("completes with today's date key", async () => {
      // Given: the repository completes the todo
      mocks.completeTodo.mockResolvedValue({ ok: true, todo: testTodo({ status: "done" }), next: null });
      const { completeTodoAction } = await import("@/features/todos/actions");

      // When: it is completed
      await completeTodoAction("todo_1");

      // Then: the repository gets a YYYY-MM-DD day for the completion
      expect(mocks.completeTodo).toHaveBeenCalledWith("user_1", "todo_1", expect.stringMatching(DAY_KEY));
      expect(mocks.revalidatePath).toHaveBeenCalledWith("/todos");
    });

    it("moves with the validated fields and today's date key", async () => {
      // Given: the repository accepts the move
      mocks.moveTodo.mockResolvedValue({ ok: true, todo: testTodo({ status: "doing" }), next: null, removedNextId: null });
      const { moveTodoAction } = await import("@/features/todos/actions");

      // When: a card is dragged to Doing
      await moveTodoAction("todo_1", { status: "doing", position: 2 });

      // Then: the move and today's date reach the repository
      expect(mocks.moveTodo).toHaveBeenCalledWith("user_1", "todo_1", { status: "doing", position: 2 }, expect.stringMatching(DAY_KEY));
    });

    it("edits, reopens and deletes through the matching repository calls", async () => {
      // Given: the repositories succeed
      mocks.updateTodo.mockResolvedValue({ ok: true, todo: testTodo() });
      mocks.reopenTodo.mockResolvedValue({ ok: true, todo: testTodo(), removedNextId: null });
      mocks.deleteTodo.mockResolvedValue({ ok: true, id: "todo_1" });
      const { deleteTodoAction, reopenTodoAction, updateTodoAction } = await import("@/features/todos/actions");

      // When: each action runs
      await updateTodoAction("todo_1", { favorite: true });
      await reopenTodoAction("todo_1", "doing");
      await deleteTodoAction("todo_1");

      // Then: each reaches its repository for this user and refreshes the page
      expect(mocks.updateTodo).toHaveBeenCalledWith("user_1", "todo_1", { favorite: true });
      expect(mocks.reopenTodo).toHaveBeenCalledWith("user_1", "todo_1", "doing");
      expect(mocks.deleteTodo).toHaveBeenCalledWith("user_1", "todo_1");
      expect(mocks.revalidatePath).toHaveBeenCalledTimes(3);
    });

    it("reopens into To do by default", async () => {
      // Given / When: reopen without a status
      mocks.reopenTodo.mockResolvedValue({ ok: true, todo: testTodo(), removedNextId: null });
      const { reopenTodoAction } = await import("@/features/todos/actions");
      await reopenTodoAction("todo_1");
      // Then: "todo" is used
      expect(mocks.reopenTodo).toHaveBeenCalledWith("user_1", "todo_1", "todo");
    });
  });

  describe("the completion day sent by the browser", () => {
    beforeEach(() => {
      // The server clock reads 2030-01-09 23:30 UTC.
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2030-01-09T23:30:00.000Z"));
      mocks.completeTodo.mockResolvedValue({ ok: true, todo: testTodo({ status: "done" }), next: null });
      mocks.moveTodo.mockResolvedValue({ ok: true, todo: testTodo({ status: "done" }), next: null, removedNextId: null });
    });
    afterEach(() => vi.useRealTimers());

    it("records the user's own day when they are already in tomorrow", async () => {
      // Given: a user in Sydney, where it is already 10 January
      const { completeTodoAction } = await import("@/features/todos/actions");
      // When: they tick a todo, sending their day
      await completeTodoAction("todo_1", "2030-01-10");
      // Then: the todo is done on their day, not the server's
      expect(mocks.completeTodo).toHaveBeenCalledWith("user_1", "todo_1", "2030-01-10");
    });

    it("uses the browser's day when a card is dragged into Done", async () => {
      // Given / When: a card is dropped on Done from a browser one day behind UTC
      const { moveTodoAction } = await import("@/features/todos/actions");
      await moveTodoAction("todo_1", { status: "done" }, "2030-01-08");
      // Then: the browser's day is used
      expect(mocks.moveTodo).toHaveBeenCalledWith("user_1", "todo_1", { status: "done" }, "2030-01-08");
    });

    it("falls back to the server's day when the browser's day is too far off", async () => {
      // Given / When: a browser claims a day three days ahead
      const { completeTodoAction } = await import("@/features/todos/actions");
      await completeTodoAction("todo_1", "2030-01-12");
      // Then: it is ignored
      expect(mocks.completeTodo).toHaveBeenCalledWith("user_1", "todo_1", todayKey());
    });

    it("falls back to the server's day when the browser's day is not a real date", async () => {
      // Given / When: an impossible date is sent
      const { moveTodoAction } = await import("@/features/todos/actions");
      await moveTodoAction("todo_1", { status: "done" }, "2030-02-30");
      // Then: it is ignored
      expect(mocks.moveTodo).toHaveBeenCalledWith("user_1", "todo_1", { status: "done" }, todayKey());
    });
  });
});