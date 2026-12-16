import { beforeEach, describe, expect, it } from "vitest";

import { createTodo, deleteTodo, listTodos, updateTodo } from "../todos.repository";
import { OTHER_USER, USER, createFakeDb, openRows, rowById, todoRow } from "./todo-db-fake";

beforeEach(() => {
  // The repositories refuse to run without a database URL; the fake never connects.
  process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/atomicly";
});

describe("todos repository", () => {
  describe("listing", () => {
    it("loads only the user's open todos and todos completed in the last 30 days", async () => {
      // Given: open, recently done and long-ago done todos, plus someone else's todo
      const db = createFakeDb({
        todos: [
          todoRow({ id: "open", position: 1 }),
          todoRow({ id: "recent", status: "done", completedOn: "2030-01-01" }),
          todoRow({ id: "old", status: "done", completedOn: "2029-12-01" }),
          todoRow({ id: "theirs", userId: OTHER_USER }),
        ],
      });

      // When: the list is loaded on 2030-01-09
      const todos = await listTodos(USER, "2030-01-09", db as never);

      // Then: only the user's open and recently completed todos come back
      expect(todos.map((todo) => todo.id).sort()).toEqual(["open", "recent"]);
      // And the query itself is scoped to the user, with a 30-day done window, in manual order
      expect(db.todo.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            userId: USER,
            OR: [{ status: { not: "done" } }, { status: "done", completedOn: { gte: "2029-12-10" } }],
          },
          orderBy: [{ position: "asc" }, { createdAt: "asc" }],
        }),
      );
    });

    it("returns plain JSON-safe todos with habit ids and ISO timestamps", async () => {
      // Given: a todo linked to a habit
      const db = createFakeDb({ todos: [todoRow({ id: "t", habits: [{ habitId: "habit_run" }] })] });
      // When: it is listed
      const [todo] = await listTodos(USER, "2030-01-09", db as never);
      // Then: links are flattened and dates are strings
      expect(todo.habitIds).toEqual(["habit_run"]);
      expect(todo.createdAt).toBe("2030-01-01T00:00:00.000Z");
      expect(todo.recurrence).toBeNull();
    });
  });

  describe("creating", () => {
    it("saves a new open todo at the end of the list (spec: create a todo with a valid title)", async () => {
      // Given: the user already has two open todos and owns one habit
      const db = createFakeDb({ todos: openRows(2), habits: [{ id: "habit_run", userId: USER, archivedAt: null }] });

      // When: they add a todo linked to that habit
      const result = await createTodo(USER, { title: " Lay out kit ", habitIds: ["habit_run"] }, db as never);

      // Then: it is saved for them, open, after the existing todos, with the link
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.todo).toMatchObject({ title: "Lay out kit", status: "todo", position: 2, habitIds: ["habit_run"] });
      expect(rowById(db, result.todo.id)?.userId).toBe(USER);
      expect(db.$transaction).toHaveBeenCalledTimes(1);
    });

    describe("with a client request id", () => {
      const requestId = "7f1c2d9e-4b3a-4c5d-8e6f-0a1b2c3d4e5f";

      it("saves the todo under that id", async () => {
        const db = createFakeDb();
        const result = await createTodo(USER, { title: "Stretch", requestId }, db as never);
        expect(result).toMatchObject({ ok: true, todo: { id: requestId, title: "Stretch" } });
      });

      it("returns the first todo on a retry instead of adding a duplicate", async () => {
        // Given: the first attempt saved, but the browser never got the answer
        const db = createFakeDb();
        const first = await createTodo(USER, { title: "Stretch", requestId }, db as never);

        // When: the same create is sent again
        const retry = await createTodo(USER, { title: "Stretch", requestId }, db as never);

        // Then: one todo, and the retry gets it back
        expect(retry).toEqual(first);
        expect(db.todos).toHaveLength(1);
      });

      it("returns the saved todo on a retry even when the cap is now full", async () => {
        // Given: the first attempt was the 50th open todo
        const db = createFakeDb({ todos: openRows(49) });
        await createTodo(USER, { title: "Stretch", requestId }, db as never);

        // When / Then: its retry is not refused by the todo it created
        expect(await createTodo(USER, { title: "Stretch", requestId }, db as never)).toMatchObject({ ok: true });
        expect(db.todos).toHaveLength(50);
      });

      it("fails generically for an id that belongs to another user's todo, revealing nothing, and saves nothing", async () => {
        const db = createFakeDb({ todos: [todoRow({ id: requestId, userId: OTHER_USER, title: "Theirs" })] });
        await expect(createTodo(USER, { title: "Stretch", requestId }, db as never)).rejects.toThrow("Couldn't save the todo.");
        expect(db.todos).toHaveLength(1);
        expect(rowById(db, requestId)?.title).toBe("Theirs");
      });

      it("rejects a malformed request id before touching the database", async () => {
        const db = createFakeDb();
        await expect(createTodo(USER, { title: "Stretch", requestId: "bad id!" }, db as never)).rejects.toThrow();
        expect(db.$transaction).not.toHaveBeenCalled();
      });
    });

    it("allows the 50th open todo (49 already open)", async () => {
      // Given: 49 open todos
      const db = createFakeDb({ todos: openRows(49) });
      // When: one more is added
      const result = await createTodo(USER, { title: "Fiftieth" }, db as never);
      // Then: it is saved
      expect(result.ok).toBe(true);
      expect(db.todos).toHaveLength(50);
    });

    it("refuses a 51st open todo with the open cap reason (spec: cap on open todos)", async () => {
      // Given: 50 open todos and some done ones that do not count
      const db = createFakeDb({ todos: [...openRows(50), todoRow({ id: "done", status: "done", completedOn: "2030-01-01" })] });

      // When: another is added
      const result = await createTodo(USER, { title: "One too many" }, db as never);

      // Then: it is refused and nothing is stored
      expect(result).toEqual({ ok: false, reason: "open_cap" });
      expect(db.todo.create).not.toHaveBeenCalled();
    });

    it("refuses an 11th recurring chore but still allows a one-off todo", async () => {
      // Given: 10 open recurring chores
      const db = createFakeDb({ todos: openRows(10, 10) });

      // When: an 11th recurring chore, then a plain todo, are added
      const recurring = await createTodo(USER, { title: "Daily", dueDate: "2030-01-09", recurrence: { kind: "daily" } }, db as never);
      const plain = await createTodo(USER, { title: "One-off" }, db as never);

      // Then: the chore is refused for the recurring cap and the one-off is saved
      expect(recurring).toEqual({ ok: false, reason: "recurring_cap" });
      expect(plain.ok).toBe(true);
    });

    it("refuses a link to another user's or an archived habit and saves nothing", async () => {
      // Given: a habit owned by someone else and an archived habit of the user's
      const db = createFakeDb({
        habits: [
          { id: "habit_theirs", userId: OTHER_USER, archivedAt: null },
          { id: "habit_archived", userId: USER, archivedAt: new Date("2030-01-01") },
        ],
      });

      // When: the user tries to link either one
      const foreign = await createTodo(USER, { title: "Sneaky", habitIds: ["habit_theirs"] }, db as never);
      const archived = await createTodo(USER, { title: "Stale", habitIds: ["habit_archived"] }, db as never);

      // Then: both are refused and no todo exists
      expect(foreign).toEqual({ ok: false, reason: "invalid_habit" });
      expect(archived).toEqual({ ok: false, reason: "invalid_habit" });
      expect(db.todos).toHaveLength(0);
    });

    it("rejects invalid input before touching the database", async () => {
      // Given / When: a blank title
      const db = createFakeDb();
      // Then: validation throws and no transaction starts
      await expect(createTodo(USER, { title: "  " }, db as never)).rejects.toThrow();
      expect(db.$transaction).not.toHaveBeenCalled();
    });
  });

  describe("editing", () => {
    it("updates only the fields sent (spec: edit notes and favourite)", async () => {
      // Given: an existing todo
      const db = createFakeDb({ todos: [todoRow({ id: "t", title: "Keep me" })] });

      // When: notes and favourite are edited
      const result = await updateTodo(USER, "t", { notes: "By the door", favorite: true }, db as never);

      // Then: those change and the title stays
      expect(result.ok && result.todo).toMatchObject({ title: "Keep me", notes: "By the door", favorite: true });
    });

    it("replaces the habit links with the new list", async () => {
      // Given: a todo linked to one habit, and a second habit the user owns
      const db = createFakeDb({
        todos: [todoRow({ id: "t", habits: [{ habitId: "habit_old" }] })],
        habits: [{ id: "habit_new", userId: USER, archivedAt: null }],
      });
      // When: the links are replaced
      const result = await updateTodo(USER, "t", { habitIds: ["habit_new"] }, db as never);
      // Then: only the new habit is linked
      expect(result.ok && result.todo.habitIds).toEqual(["habit_new"]);
    });

    describe("with a link to a habit that was archived later", () => {
      const seed = () =>
        createFakeDb({
          todos: [todoRow({ id: "t", title: "Old title", habits: [{ habitId: "habit_archived" }] })],
          habits: [
            { id: "habit_archived", userId: USER, archivedAt: new Date("2030-01-05T00:00:00.000Z") },
            { id: "habit_live", userId: USER, archivedAt: null },
          ],
        });

      it("still saves a title edit that resends the existing links", async () => {
        // Given: a todo still linked to an archived habit
        const db = seed();
        // When: the edit form saves a new title with the unchanged link list
        const result = await updateTodo(USER, "t", { title: "New title", habitIds: ["habit_archived"] }, db as never);
        // Then: the edit succeeds and the old link stays
        expect(result.ok && result.todo).toMatchObject({ title: "New title", habitIds: ["habit_archived"] });
      });

      it("refuses to newly link a different archived habit", async () => {
        // Given: a plain todo and an archived habit
        const db = createFakeDb({
          todos: [todoRow({ id: "t" })],
          habits: [{ id: "habit_archived", userId: USER, archivedAt: new Date("2030-01-05T00:00:00.000Z") }],
        });
        // When: the archived habit is added as a new link
        const result = await updateTodo(USER, "t", { habitIds: ["habit_archived"] }, db as never);
        // Then: it is refused
        expect(result).toEqual({ ok: false, reason: "invalid_habit" });
      });

      it("lets the archived link be removed while adding a live habit", async () => {
        // Given: a todo still linked to an archived habit
        const db = seed();
        // When: the archived link is swapped for a live habit
        const result = await updateTodo(USER, "t", { habitIds: ["habit_live"] }, db as never);
        // Then: only the live habit is linked
        expect(result.ok && result.todo.habitIds).toEqual(["habit_live"]);
      });
    });

    it("refuses to make an 11th open todo recurring", async () => {
      // Given: 10 recurring chores plus one plain open todo
      const db = createFakeDb({ todos: [...openRows(10, 10), todoRow({ id: "plain", position: 20 })] });

      // When: the plain todo is turned into a weekly chore
      const result = await updateTodo(USER, "plain", { dueDate: "2030-01-07", recurrence: { kind: "weekly", weekdays: [1] } }, db as never);

      // Then: it is refused and stays a one-off
      expect(result).toEqual({ ok: false, reason: "recurring_cap" });
      expect(rowById(db, "plain")?.recurrence).toBeNull();
    });

    it("lets an already-recurring todo change its rule at the cap", async () => {
      // Given: 10 recurring chores
      const db = createFakeDb({ todos: openRows(10, 10) });
      // When: one of them switches from daily to monthly
      const result = await updateTodo(USER, "open_0", { recurrence: { kind: "monthly", day: 1 } }, db as never);
      // Then: it is allowed, as it does not add a recurring slot
      expect(result.ok && result.todo.recurrence).toEqual({ kind: "monthly", day: 1 });
    });

    it("refuses recurrence on a todo with no due date", async () => {
      // Given: an undated todo
      const db = createFakeDb({ todos: [todoRow({ id: "t" })] });
      // When: it is made recurring without a date
      const result = await updateTodo(USER, "t", { recurrence: { kind: "daily" } }, db as never);
      // Then: it is refused with the due-date reason
      expect(result).toEqual({ ok: false, reason: "recurrence_needs_due_date" });
    });

    it("cannot edit another user's todo (spec: cross-user access)", async () => {
      // Given: a todo owned by someone else
      const db = createFakeDb({ todos: [todoRow({ id: "theirs", userId: OTHER_USER, title: "Theirs" })] });
      // When: the user tries to rename it
      const result = await updateTodo(USER, "theirs", { title: "Mine now" }, db as never);
      // Then: it is "not found" and unchanged
      expect(result).toEqual({ ok: false, reason: "not_found" });
      expect(rowById(db, "theirs")?.title).toBe("Theirs");
    });
  });

  describe("deleting", () => {
    it("deletes the user's todo", async () => {
      // Given: a todo
      const db = createFakeDb({ todos: [todoRow({ id: "t" })] });
      // When: it is deleted
      const result = await deleteTodo(USER, "t", db as never);
      // Then: it is gone
      expect(result).toEqual({ ok: true, id: "t" });
      expect(db.todos).toHaveLength(0);
    });

    it("leaves another user's todo alone and reports not found", async () => {
      // Given: someone else's todo
      const db = createFakeDb({ todos: [todoRow({ id: "theirs", userId: OTHER_USER })] });
      // When: the user tries to delete it
      const result = await deleteTodo(USER, "theirs", db as never);
      // Then: nothing is deleted
      expect(result).toEqual({ ok: false, reason: "not_found" });
      expect(db.todos).toHaveLength(1);
    });
  });
});
