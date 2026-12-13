import { beforeEach, describe, expect, it } from "vitest";

import { mergeBackup } from "../backup-import";
import { backupTodo, envelope, makeDb, weekly, writtenIds } from "./_backup-import-todos-fake";


/**
 * Tests for restoring todos from a backup: links to the user's habits are
 * kept and unknown ones dropped, rows past the 50-open / 10-recurring caps are
 * skipped and counted, done todos are never capped, and an older backup
 * without todos still imports.
 */
describe("mergeBackup todos", () => {
  beforeEach(() => {
    process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/atomicly";
  });

  it("imports an older backup with no todos block and leaves todos alone", async () => {
    // Given: a backup made before todos existed
    const { db, tx } = makeDb();

    // When
    const summary = await mergeBackup("user_1", envelope({ habits: [] }), db as never);

    // Then: it succeeds and no todo is touched
    expect(summary.todos).toBe(0);
    expect(tx.todo.updateMany).not.toHaveBeenCalled();
    expect(tx.todo.createMany).not.toHaveBeenCalled();
  });

  it("restores a todo with its fields, identities and links to the user's own habits only", async () => {
    // Given: a todo linked to one habit the user owns and one that does not exist
    const { db, tx, table } = makeDb({ ownedHabits: ["h_read"] });
    const file = envelope({
      todos: [
        backupTodo({
          status: "doing",
          favorite: true,
          dueDate: "2030-01-10",
          recurrence: weekly,
          identities: ["a reader"],
          habitIds: ["h_read", "h_gone"],
          completedOn: "2030-01-02",
        }),
      ],
    });

    // When
    const summary = await mergeBackup("user_1", file, db as never);

    // Then: one todo is written, for this user, with the unknown link dropped
    expect(summary.todos).toBe(1);
    expect(table.get("t1")).toMatchObject({
      id: "t1",
      userId: "user_1",
      title: "Book dentist",
      status: "doing",
      favorite: true,
      dueDate: "2030-01-10",
      recurrence: weekly,
      identities: ["a reader"],
    });
    expect(tx.todoHabit.createMany).toHaveBeenCalledWith({ data: [{ todoId: "t1", habitId: "h_read" }], skipDuplicates: true });
    // And: an open todo never keeps a completion day
    expect(table.get("t1")?.completedOn).toBeNull();
  });

  it("imports 50 of 55 open todos and counts the other 5 as skipped", async () => {
    // Given: 55 open one-off todos and an empty account
    const { db, table } = makeDb();
    const todos = Array.from({ length: 55 }, (_, i) => backupTodo({ id: `t${i}`, title: `Task ${i}` }));

    // When
    const summary = await mergeBackup("user_1", envelope({ todos }), db as never);

    // Then: the open cap of 50 holds
    expect(summary.todos).toBe(50);
    expect(summary.skipped).toBe(5);
    expect(writtenIds(table)).toHaveLength(50);
  });

  it("imports 10 of 12 recurring todos", async () => {
    // Given: 12 open recurring todos
    const { db } = makeDb();
    const todos = Array.from({ length: 12 }, (_, i) =>
      backupTodo({ id: `r${i}`, dueDate: "2030-01-14", recurrence: weekly }),
    );

    // When
    const summary = await mergeBackup("user_1", envelope({ todos }), db as never);

    // Then: the recurring cap of 10 holds
    expect(summary.todos).toBe(10);
    expect(summary.skipped).toBe(2);
  });

  it("counts the todos already in the account against the caps, but not a todo being refreshed", async () => {
    // Given: the account already has 49 open todos, one of which (t0) is also in the backup
    const openTodos = Array.from({ length: 49 }, (_, i) => ({ id: `t${i}` }));
    const { db, table } = makeDb({ openTodos });
    const todos = [backupTodo({ id: "t0" }), backupTodo({ id: "new1" }), backupTodo({ id: "new2" })];

    // When
    const summary = await mergeBackup("user_1", envelope({ todos }), db as never);

    // Then: refreshing t0 is fine, one new todo fills the 50th slot, the last is skipped
    expect(writtenIds(table)).toEqual(["t0", "new1"]);
    expect(summary.skipped).toBe(1);
  });

  it("takes the user's todo lock before counting their open todos", async () => {
    // Given: a backup with one open todo
    const { db, tx } = makeDb();

    // When
    await mergeBackup("user_1", envelope({ todos: [backupTodo()] }), db as never);

    // Then: the lock for user_1 runs before the open todos are counted
    const [, lockedUser] = tx.$executeRaw.mock.calls[0] as [TemplateStringsArray, string];
    expect(lockedUser).toBe("user_1");
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.todo.findMany.mock.invocationCallOrder[0]);
  });

  it("always imports done todos, even when the account is at the open cap", async () => {
    // Given: a full account and three done todos in the backup
    const openTodos = Array.from({ length: 50 }, (_, i) => ({ id: `open${i}` }));
    const { db } = makeDb({ openTodos });
    const todos = Array.from({ length: 3 }, (_, i) =>
      backupTodo({ id: `d${i}`, status: "done", completedOn: "2030-01-05" }),
    );

    // When
    const summary = await mergeBackup("user_1", envelope({ todos }), db as never);

    // Then: all three are restored
    expect(summary.todos).toBe(3);
    expect(summary.skipped).toBe(0);
  });

  it("never overwrites a todo owned by a different user", async () => {
    // Given: a todo id that already belongs to someone else
    const { db, tx, table } = makeDb({ foreignTodoIds: ["t1"] });

    // When
    const summary = await mergeBackup("user_1", envelope({ todos: [backupTodo()] }), db as never);

    // Then: it is skipped, not written
    expect(table.get("t1")).toMatchObject({ userId: "someone_else", title: "Theirs" });
    expect(tx.todoHabit.deleteMany).not.toHaveBeenCalled();
    expect(summary.skipped).toBe(1);
  });

  it("rejects the whole file when a todo row is invalid", async () => {
    // Given: a todo with no title (like any other invalid backup record)
    const { db, tx } = makeDb();

    // When / Then: validation fails before anything is written
    await expect(mergeBackup("user_1", envelope({ todos: [backupTodo({ title: "" })] }), db as never)).rejects.toThrow();
    expect(tx.todo.updateMany).not.toHaveBeenCalled();
    expect(tx.todo.createMany).not.toHaveBeenCalled();
  });

});
