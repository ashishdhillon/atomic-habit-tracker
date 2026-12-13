import { beforeEach, describe, expect, it } from "vitest";

import { completeTodo, moveTodo, reopenTodo } from "../todo-lifecycle.repository";
import { createTodo, updateTodo } from "../todos.repository";
import { USER, createFakeDb, openRows, todoRow, type FakeDb } from "./todo-db-fake";

/**
 * Every save that checks the 50-open / 10-recurring caps first takes a
 * per-user database lock, so two saves arriving at once are handled one after
 * the other and can never both squeeze past the cap. These tests check that
 * the lock is taken for the right user and BEFORE the todos are counted.
 */

beforeEach(() => {
  process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/atomicly";
});

/** The SQL text and user id passed to the lock query. */
function lockCall(db: FakeDb) {
  const [strings, userId] = db.$executeRaw.mock.calls[0] as [TemplateStringsArray, string];
  return { sql: strings.join("?"), userId };
}

/** True when the lock ran before the first open-todo count. */
function lockedBeforeCount(db: FakeDb) {
  const lockAt = db.$executeRaw.mock.invocationCallOrder[0];
  const countAt = db.todo.findMany.mock.invocationCallOrder[0];
  return lockAt !== undefined && countAt !== undefined && lockAt < countAt;
}

describe("todo cap locking", () => {
  it("locks the user's todos before counting when creating a todo", async () => {
    // Given: an account one slot under the open cap
    const db = createFakeDb({ todos: openRows(49) });

    // When: a todo is created
    await createTodo(USER, { title: "Call the bank" }, db as never);

    // Then: the user's advisory lock was taken first
    expect(lockCall(db)).toEqual({ sql: "SELECT pg_advisory_xact_lock(hashtext(?))", userId: USER });
    expect(lockedBeforeCount(db)).toBe(true);
  });

  it("locks before counting when an edit makes a todo recurring", async () => {
    // Given: a one-off open todo with a due date
    const db = createFakeDb({ todos: [todoRow({ id: "t", dueDate: "2030-01-09" })] });

    // When: it is edited to repeat daily
    await updateTodo(USER, "t", { recurrence: { kind: "daily" } }, db as never);

    // Then: the lock came before the recurring count
    expect(lockCall(db).userId).toBe(USER);
    expect(lockedBeforeCount(db)).toBe(true);
  });

  it("locks before counting when reopening a done todo", async () => {
    // Given: a done todo
    const db = createFakeDb({ todos: [todoRow({ id: "t", status: "done", completedOn: "2030-01-08" })] });

    // When: it is reopened
    await reopenTodo(USER, "t", "todo", db as never);

    // Then: the lock came before the open count
    expect(lockCall(db).userId).toBe(USER);
    expect(lockedBeforeCount(db)).toBe(true);
  });

  it("locks the user's todos before reading the todo when completing it", async () => {
    // Given: an open recurring todo
    const db = createFakeDb({ todos: [todoRow({ id: "t", dueDate: "2030-01-09", recurrence: { kind: "daily" } })] });

    // When: it is ticked off
    await completeTodo(USER, "t", "2030-01-09", db as never);

    // Then: the lock came before the todo was read, so a simultaneous move waits
    const lockAt = db.$executeRaw.mock.invocationCallOrder[0];
    const readAt = db.todo.findFirst.mock.invocationCallOrder[0];
    expect(lockCall(db).userId).toBe(USER);
    expect(lockAt).toBeDefined();
    expect(lockAt).toBeLessThan(readAt);
  });

  it("locks before counting when a Board move takes a todo out of Done", async () => {
    // Given: a done todo
    const db = createFakeDb({ todos: [todoRow({ id: "t", status: "done", completedOn: "2030-01-08" })] });

    // When: it is dragged back to Doing
    await moveTodo(USER, "t", { status: "doing" }, "2030-01-09", db as never);

    // Then: the lock came before the open count
    expect(lockCall(db).userId).toBe(USER);
    expect(lockedBeforeCount(db)).toBe(true);
  });
});
