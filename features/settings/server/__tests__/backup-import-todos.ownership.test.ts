import { beforeEach, describe, expect, it } from "vitest";

import { mergeBackup } from "../backup-import";
import { backupTodo, envelope, makeDb } from "./_backup-import-todos-fake";

/**
 * Tests that a todo import only ever writes rows this user owns: series links
 * must point at the user's own todos, and an id another account takes at the
 * same moment is skipped rather than overwritten.
 */

describe("mergeBackup todo ownership", () => {
  beforeEach(() => {
    process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/atomicly";
  });

  it("drops a series link that points at another user's todo", async () => {
    // Given: a crafted backup whose todo claims to follow someone else's todo
    const { db, table } = makeDb({ foreignTodoIds: ["their_todo"] });
    const file = envelope({ todos: [backupTodo({ generatedFromId: "their_todo" })] });

    // When
    await mergeBackup("user_1", file, db as never);

    // Then: the todo is restored without the link, so their series is untouched
    expect(table.get("t1")?.generatedFromId).toBeNull();
  });

  it("drops a series link to a todo that exists nowhere", async () => {
    // Given: a link to an id that is not in the account or the file
    const { db, table } = makeDb();

    // When
    await mergeBackup("user_1", envelope({ todos: [backupTodo({ generatedFromId: "ghost" })] }), db as never);

    // Then: the link is dropped
    expect(table.get("t1")?.generatedFromId).toBeNull();
  });

  it("keeps a series link to the user's own saved todo", async () => {
    // Given: the predecessor is already in the user's account
    const { db, table } = makeDb({ ownTodoIds: ["mine"] });

    // When
    await mergeBackup("user_1", envelope({ todos: [backupTodo({ generatedFromId: "mine" })] }), db as never);

    // Then: the link survives
    expect(table.get("t1")?.generatedFromId).toBe("mine");
  });

  it("keeps a series link to a predecessor restored later in the same file", async () => {
    // Given: the successor is listed before its predecessor in the backup
    const { db, table } = makeDb();
    const todos = [
      backupTodo({ id: "next", generatedFromId: "prev" }),
      backupTodo({ id: "prev", status: "done", completedOn: "2030-01-05" }),
    ];

    // When
    await mergeBackup("user_1", envelope({ todos }), db as never);

    // Then: the link survives because "prev" is restored by this import
    expect(table.get("next")?.generatedFromId).toBe("prev");
  });

  describe("when another account takes the same id between the check and the write", () => {
    it("skips the row instead of overwriting their todo, and writes no habit links", async () => {
      // Given: t1 looked free at the ownership check but another account now owns it
      const { db, tx, table } = makeDb({ ownedHabits: ["h_read"], foreignTodoIds: ["t1"], hiddenFromPrecheck: ["t1"] });

      // When
      const summary = await mergeBackup("user_1", envelope({ todos: [backupTodo({ habitIds: ["h_read"] })] }), db as never);

      // Then: their todo is untouched and counted as skipped
      expect(table.get("t1")).toMatchObject({ userId: "someone_else", title: "Theirs" });
      expect(summary).toMatchObject({ todos: 0, skipped: 1 });
      expect(tx.todoHabit.deleteMany).not.toHaveBeenCalled();
      expect(tx.todoHabit.createMany).not.toHaveBeenCalled();
    });

    it("keeps the first account's new todo when a second account imports the same id", async () => {
      // Given: user_1 has just restored t1, and user_2's import missed it at the check
      const { db, table } = makeDb({ hiddenFromPrecheck: ["t1"] });
      await mergeBackup("user_1", envelope({ todos: [backupTodo()] }), db as never);

      // When
      const summary = await mergeBackup("user_2", envelope({ todos: [backupTodo({ title: "Overwrite" })] }), db as never);

      // Then: the todo still belongs to user_1, unchanged
      expect(table.get("t1")).toMatchObject({ userId: "user_1", title: "Book dentist" });
      expect(summary).toMatchObject({ todos: 0, skipped: 1 });
    });

    it("drops a series link to a predecessor that could not be saved", async () => {
      // Given: "prev" is in the file but another account took that id first
      const { db, table } = makeDb({ foreignTodoIds: ["prev"], hiddenFromPrecheck: ["prev"] });
      const todos = [
        backupTodo({ id: "next", generatedFromId: "prev" }),
        backupTodo({ id: "prev", status: "done", completedOn: "2030-01-05" }),
      ];

      // When
      await mergeBackup("user_1", envelope({ todos }), db as never);

      // Then: "next" is restored without pointing at their todo
      expect(table.get("next")?.generatedFromId).toBeNull();
    });
  });
});
