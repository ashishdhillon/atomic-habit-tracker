import { beforeEach, describe, expect, it } from "vitest";

import { completeTodo, moveTodo, reopenTodo } from "../todo-lifecycle.repository";
import { OTHER_USER, USER, createFakeDb, openRows, rowById, todoRow } from "./todo-db-fake";

const TODAY = "2030-01-09";

beforeEach(() => {
  // The repositories refuse to run without a database URL; the fake never connects.
  process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/atomicly";
});

/** A weekly Monday/Thursday chore due Monday 2030-01-07, allocated to that week. */
const weeklyChore = (patch = {}) =>
  todoRow({
    id: "chore",
    title: "Bins out",
    dueDate: "2030-01-07",
    weekOf: "2030-01-07",
    recurrence: { kind: "weekly", weekdays: [1, 4] },
    identities: ["a tidy person"],
    habits: [{ habitId: "habit_tidy" }],
    position: 3,
    ...patch,
  });

describe("todo lifecycle", () => {
  describe("completing", () => {
    it("marks a one-off todo done on today's date with no successor", async () => {
      // Given: an open one-off todo
      const db = createFakeDb({ todos: [todoRow({ id: "t" })] });

      // When: it is completed
      const result = await completeTodo(USER, "t", TODAY, db as never);

      // Then: it is done today and nothing new is created
      expect(result).toMatchObject({ ok: true, todo: { status: "done", completedOn: TODAY }, next: null });
      expect(db.todos).toHaveLength(1);
    });

    it("creates the next occurrence of a recurring chore (spec: complete a weekly chore)", async () => {
      // Given: a weekly Mon/Thu chore due Monday
      const db = createFakeDb({ todos: [weeklyChore()] });

      // When: it is completed
      const result = await completeTodo(USER, "chore", TODAY, db as never);

      // Then: it is done and an open copy is due Thursday, carrying the same details and links
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.todo.status).toBe("done");
      expect(result.next).toMatchObject({
        title: "Bins out",
        status: "todo",
        dueDate: "2030-01-10",
        weekOf: "2030-01-07",
        recurrence: { kind: "weekly", weekdays: [1, 4] },
        generatedFromId: "chore",
        habitIds: ["habit_tidy"],
        identities: ["a tidy person"],
        completedOn: null,
        position: 3,
      });
      expect(db.todos).toHaveLength(2);
    });

    it("moves the week allocation along when the next due date is in a later week", async () => {
      // Given: the same chore, now due Thursday
      const db = createFakeDb({ todos: [weeklyChore({ dueDate: "2030-01-10" })] });
      // When: it is completed
      const result = await completeTodo(USER, "chore", TODAY, db as never);
      // Then: the next one is due next Monday and allocated to next week
      expect(result.ok && result.next).toMatchObject({ dueDate: "2030-01-14", weekOf: "2030-01-14" });
    });

    it("brings a specific-days todo back on its next picked day, and ends it after the last", async () => {
      // Given: a todo picked for Mon 7th and Fri 11th, due Monday
      const dates = { kind: "dates", dates: ["2030-01-07", "2030-01-11"] };
      const db = createFakeDb({ todos: [todoRow({ id: "p", dueDate: "2030-01-07", recurrence: dates })] });

      // When: Monday's one is completed, then Friday's
      const first = await completeTodo(USER, "p", TODAY, db as never);
      const fridayId = first.ok ? first.next?.id ?? "" : "";
      const last = await completeTodo(USER, fridayId, TODAY, db as never);

      // Then: Friday's came back once, and nothing follows it
      expect(first.ok && first.next?.dueDate).toBe("2030-01-11");
      expect(last).toMatchObject({ ok: true, next: null });
      expect(db.todos).toHaveLength(2);
    });

    it("does not create a second successor when completed twice", async () => {
      // Given: a daily chore
      const db = createFakeDb({ todos: [todoRow({ id: "d", dueDate: TODAY, recurrence: { kind: "daily" } })] });

      // When: it is completed twice (e.g. a double click)
      const first = await completeTodo(USER, "d", TODAY, db as never);
      const second = await completeTodo(USER, "d", "2030-01-10", db as never);

      // Then: there is exactly one successor and the completion date is not changed
      expect(db.todos.filter((row) => row.generatedFromId === "d")).toHaveLength(1);
      expect(second.ok && second.next?.id).toBe(first.ok && first.next?.id);
      expect(rowById(db, "d")?.completedOn).toBe(TODAY);
    });

    it("treats a retried completion of a one-off todo as a no-op success", async () => {
      // Given: a one-off todo whose first completion saved, though the browser never heard back
      const db = createFakeDb({ todos: [todoRow({ id: "o" })] });
      const first = await completeTodo(USER, "o", TODAY, db as never);
      db.todo.update.mockClear();

      // When: the user retries the completion on a later day
      const retry = await completeTodo(USER, "o", "2030-01-10", db as never);

      // Then: it succeeds with the same saved todo, writes nothing and keeps the first completion day
      expect(retry).toEqual(first);
      expect(db.todo.update).not.toHaveBeenCalled();
      expect(db.todos).toHaveLength(1);
      expect(rowById(db, "o")).toMatchObject({ status: "done", completedOn: TODAY });
    });

    it("reports another user's todo as not found and changes nothing", async () => {
      // Given: someone else's todo
      const db = createFakeDb({ todos: [todoRow({ id: "theirs", userId: OTHER_USER })] });
      // When: the user tries to complete it
      const result = await completeTodo(USER, "theirs", TODAY, db as never);
      // Then: it is untouched
      expect(result).toEqual({ ok: false, reason: "not_found" });
      expect(rowById(db, "theirs")?.status).toBe("todo");
    });

    it("throws on a malformed completion date before touching the database", async () => {
      // Given / When: an invalid date key
      const db = createFakeDb({ todos: [todoRow({ id: "t" })] });
      // Then: it throws and no transaction starts
      await expect(completeTodo(USER, "t", "2030-02-30", db as never)).rejects.toThrow(RangeError);
      expect(db.$transaction).not.toHaveBeenCalled();
    });
  });

  describe("reopening", () => {
    it("removes the open successor when a recurring chore is reopened (spec: reopen undoes generation)", async () => {
      // Given: a chore completed today, with its generated open successor
      const db = createFakeDb({ todos: [weeklyChore()] });
      await completeTodo(USER, "chore", TODAY, db as never);

      // When: the chore is reopened
      const result = await reopenTodo(USER, "chore", "todo", db as never);

      // Then: the chore is open again with no completion date and the successor is gone
      expect(result).toMatchObject({ ok: true, todo: { status: "todo", completedOn: null } });
      expect(result.ok && result.removedNextId).toBeTruthy();
      expect(db.todos.map((row) => row.id)).toEqual(["chore"]);
    });

    it("keeps a successor the user has already completed", async () => {
      // Given: a done chore whose successor is also done
      const db = createFakeDb({
        todos: [
          weeklyChore({ status: "done", completedOn: "2030-01-07" }),
          weeklyChore({ id: "next", generatedFromId: "chore", dueDate: "2030-01-10", status: "done", completedOn: TODAY }),
        ],
      });

      // When: the original is reopened
      const result = await reopenTodo(USER, "chore", "todo", db as never);

      // Then: the completed successor stays as history
      expect(result.ok && result.removedNextId).toBeNull();
      expect(rowById(db, "next")?.status).toBe("done");
    });

    it("refuses to reopen when it would make a 51st open todo (spec: reopen at the cap)", async () => {
      // Given: 50 open todos and a done one-off
      const db = createFakeDb({ todos: [...openRows(50), todoRow({ id: "done", status: "done", completedOn: TODAY })] });

      // When: the done todo is reopened
      const result = await reopenTodo(USER, "done", "todo", db as never);

      // Then: it is refused and stays done
      expect(result).toEqual({ ok: false, reason: "open_cap" });
      expect(rowById(db, "done")?.status).toBe("done");
    });

    it("allows reopening a recurring chore at the cap because its open successor is removed", async () => {
      // Given: 49 other open todos plus a done chore's open successor (50 open in total)
      const db = createFakeDb({
        todos: [
          ...openRows(49),
          weeklyChore({ status: "done", completedOn: TODAY }),
          weeklyChore({ id: "next", generatedFromId: "chore", dueDate: "2030-01-10" }),
        ],
      });

      // When: the chore is reopened
      const result = await reopenTodo(USER, "chore", "todo", db as never);

      // Then: it swaps places with its successor, keeping the count at 50
      expect(result.ok).toBe(true);
      expect(db.todos.filter((row) => row.status !== "done")).toHaveLength(50);
    });

    it("refuses to reopen an 11th recurring chore", async () => {
      // Given: 10 open recurring chores and a done chore with no open successor
      const db = createFakeDb({
        todos: [...openRows(10, 10), todoRow({ id: "chore", status: "done", dueDate: TODAY, recurrence: { kind: "daily" } })],
      });
      // When: it is reopened
      const result = await reopenTodo(USER, "chore", "todo", db as never);
      // Then: the recurring cap refuses it
      expect(result).toEqual({ ok: false, reason: "recurring_cap" });
    });

    it("can reopen straight into Doing", async () => {
      // Given: a done one-off
      const db = createFakeDb({ todos: [todoRow({ id: "t", status: "done", completedOn: TODAY })] });
      // When: it is reopened as "doing"
      const result = await reopenTodo(USER, "t", "doing", db as never);
      // Then: it is in progress
      expect(result.ok && result.todo.status).toBe("doing");
    });

    it("reports another user's todo as not found", async () => {
      // Given / When: someone else's done todo is reopened
      const db = createFakeDb({ todos: [todoRow({ id: "theirs", userId: OTHER_USER, status: "done" })] });
      // Then: it is not found
      expect(await reopenTodo(USER, "theirs", "todo", db as never)).toEqual({ ok: false, reason: "not_found" });
    });
  });

  describe("moving", () => {
    it("moves a card to Doing at a new position (spec: drag a card to Doing)", async () => {
      // Given: an open todo
      const db = createFakeDb({ todos: [todoRow({ id: "t", position: 4 })] });
      // When: it is dragged to the top of Doing
      const result = await moveTodo(USER, "t", { status: "doing", position: 0 }, TODAY, db as never);
      // Then: its status and position change
      expect(result).toMatchObject({ ok: true, todo: { status: "doing", position: 0 }, next: null, removedNextId: null });
    });

    it("moves a card to another day in the Week view without changing its status", async () => {
      // Given: an open todo due Wednesday
      const db = createFakeDb({ todos: [todoRow({ id: "t", dueDate: TODAY })] });
      // When: it is dropped on Thursday
      const result = await moveTodo(USER, "t", { dueDate: "2030-01-10" }, TODAY, db as never);
      // Then: only the date changes
      expect(result.ok && result.todo).toMatchObject({ status: "todo", dueDate: "2030-01-10" });
    });

    it("allocates an undated todo to a week", async () => {
      // Given: an undated todo
      const db = createFakeDb({ todos: [todoRow({ id: "t" })] });
      // When: it is moved into this week's lane
      const result = await moveTodo(USER, "t", { weekOf: "2030-01-07" }, TODAY, db as never);
      // Then: it is allocated to that Monday
      expect(result.ok && result.todo.weekOf).toBe("2030-01-07");
    });

    it("completes a recurring chore dragged into Done, creating its successor", async () => {
      // Given: a weekly chore
      const db = createFakeDb({ todos: [weeklyChore()] });
      // When: it is dragged into Done
      const result = await moveTodo(USER, "chore", { status: "done", position: 0 }, TODAY, db as never);
      // Then: it is completed today and the next occurrence exists
      expect(result.ok && result.todo).toMatchObject({ status: "done", completedOn: TODAY, position: 0 });
      expect(result.ok && result.next?.dueDate).toBe("2030-01-10");
    });

    it("never recreates a deleted successor when a done card is moved within Done", async () => {
      // Given: a completed chore whose next occurrence the user has deleted
      const db = createFakeDb({ todos: [weeklyChore({ status: "done", completedOn: TODAY })] });

      // When: the done card is dragged to a new spot in the Done column
      const result = await moveTodo(USER, "chore", { status: "done", position: 0 }, TODAY, db as never);

      // Then: it just moves; no new occurrence appears and the completion day is unchanged
      expect(result).toMatchObject({ ok: true, todo: { status: "done", completedOn: TODAY, position: 0 }, next: null });
      expect(db.todos.filter((row) => row.generatedFromId === "chore")).toHaveLength(0);
      expect(db.todo.create).not.toHaveBeenCalled();
    });

    it("returns the existing successor when a done card is moved within Done", async () => {
      // Given: a completed chore whose next occurrence still exists
      const db = createFakeDb({
        todos: [
          weeklyChore({ status: "done", completedOn: TODAY }),
          weeklyChore({ id: "next", generatedFromId: "chore", dueDate: "2030-01-10" }),
        ],
      });

      // When: the done card is moved within Done
      const result = await moveTodo(USER, "chore", { status: "done", position: 1 }, TODAY, db as never);

      // Then: the existing successor is reported and nothing new is created
      expect(result.ok && result.next?.id).toBe("next");
      expect(db.todo.create).not.toHaveBeenCalled();
    });

    it("reopens a todo dragged out of Done, removing its open successor", async () => {
      // Given: a completed chore with an open successor
      const db = createFakeDb({ todos: [weeklyChore()] });
      await completeTodo(USER, "chore", TODAY, db as never);

      // When: it is dragged back to To do
      const result = await moveTodo(USER, "chore", { status: "todo" }, TODAY, db as never);

      // Then: it is open again and the successor is gone
      expect(result.ok && result.todo.completedOn).toBeNull();
      expect(db.todos).toHaveLength(1);
    });

    it("refuses to drag a todo out of Done past the open cap", async () => {
      // Given: 50 open todos and a done one
      const db = createFakeDb({ todos: [...openRows(50), todoRow({ id: "done", status: "done", completedOn: TODAY })] });
      // When / Then: dragging it to Doing is refused
      expect(await moveTodo(USER, "done", { status: "doing" }, TODAY, db as never)).toEqual({ ok: false, reason: "open_cap" });
    });

    it("refuses to clear the due date of a recurring chore", async () => {
      // Given: a recurring chore
      const db = createFakeDb({ todos: [weeklyChore()] });
      // When: a move removes its due date
      const result = await moveTodo(USER, "chore", { dueDate: null }, TODAY, db as never);
      // Then: it is refused and keeps its date
      expect(result).toEqual({ ok: false, reason: "recurrence_needs_due_date" });
      expect(rowById(db, "chore")?.dueDate).toBe("2030-01-07");
    });

    it("reports another user's todo as not found", async () => {
      // Given / When: someone else's todo is moved
      const db = createFakeDb({ todos: [todoRow({ id: "theirs", userId: OTHER_USER })] });
      // Then: it is not found and unchanged
      expect(await moveTodo(USER, "theirs", { status: "doing" }, TODAY, db as never)).toEqual({ ok: false, reason: "not_found" });
      expect(rowById(db, "theirs")?.status).toBe("todo");
    });
  });
});
