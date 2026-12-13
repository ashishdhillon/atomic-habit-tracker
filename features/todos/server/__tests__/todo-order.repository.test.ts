import { beforeEach, describe, expect, it } from "vitest";

import { reorderTodos } from "../todo-order.repository";
import { OTHER_USER, USER, createFakeDb, rowById, todoRow } from "./todo-db-fake";

/** Renumbering a Board/Week column after a drag, scoped to the signed-in user. */

beforeEach(() => {
  process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/atomicly";
});

describe("todo order repository", () => {
  it("numbers the given todos 0, 1, 2 in list order so c above a gives c, a, b", async () => {
    // Given: a, b and c that collided on the same stored position
    const db = createFakeDb({
      todos: [todoRow({ id: "a", position: 1 }), todoRow({ id: "b", position: 1 }), todoRow({ id: "c", position: 1 })],
    });

    // When: the column is saved as c, a, b
    const result = await reorderTodos(USER, ["c", "a", "b"], db as never);

    // Then: reading back by position gives c, a, b, all in one transaction
    const order = [...db.todos].sort((left, right) => left.position - right.position).map((row) => row.id);
    expect(order).toEqual(["c", "a", "b"]);
    expect(result).toEqual({ ok: true, updated: 3 });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it("ignores ids that are not the user's and leaves those todos alone", async () => {
    // Given: the user's todo and another user's todo
    const db = createFakeDb({
      todos: [todoRow({ id: "mine", position: 5 }), todoRow({ id: "theirs", userId: OTHER_USER, position: 9 })],
    });

    // When: a crafted request lists both
    const result = await reorderTodos(USER, ["theirs", "mine"], db as never);

    // Then: only the user's todo is renumbered (keeping its slot in the list); the other is untouched
    expect(rowById(db, "mine")?.position).toBe(1);
    expect(rowById(db, "theirs")?.position).toBe(9);
    expect(result).toEqual({ ok: true, updated: 1 });
  });

  it("refuses more than 60 ids before writing anything", async () => {
    // Given: 61 ids
    const db = createFakeDb();
    const ids = Array.from({ length: 61 }, (_, index) => `t${index}`);
    // When / Then
    await expect(reorderTodos(USER, ids, db as never)).rejects.toThrow();
    expect(db.todo.updateMany).not.toHaveBeenCalled();
  });
});