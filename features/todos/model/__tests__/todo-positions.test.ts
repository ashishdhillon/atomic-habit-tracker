import { describe, expect, it } from "vitest";

import { testTodo } from "@/lib/test/fixtures";

import { applyTodoOrder, orderWithMoved } from "../todo-positions";

/**
 * Card order after a move: the target column is renumbered in its new order,
 * so cards that used to share a position can no longer swap by accident.
 */

describe("orderWithMoved", () => {
  it("puts c above a as c, a, b", () => {
    // Given: a column a, b, c
    // When: c is dropped at the top
    // Then: the new order is c, a, b
    expect(orderWithMoved(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
  });

  it("inserts a card from another column at the given slot, or at the end", () => {
    // Given: a column a, b and a card x from elsewhere
    // When / Then: x is placed between them, or at the bottom when the slot is past the end
    expect(orderWithMoved(["a", "b"], "x", 1)).toEqual(["a", "x", "b"]);
    expect(orderWithMoved(["a", "b"], "x", 99)).toEqual(["a", "b", "x"]);
  });
});

describe("applyTodoOrder", () => {
  it("numbers the listed todos 0, 1, 2 in order so tied positions sort correctly", () => {
    // Given: a, b and c all stored at position 0 (the collision from integer midpoints)
    const todos = ["a", "b", "c"].map((id) => testTodo({ id, position: 0 }));

    // When: the column is renumbered as c, a, b
    const ordered = applyTodoOrder(todos, ["c", "a", "b"]);

    // Then: sorting by position gives c, a, b
    const byPosition = [...ordered].sort((left, right) => left.position - right.position).map((todo) => todo.id);
    expect(byPosition).toEqual(["c", "a", "b"]);
  });

  it("leaves todos that are not in the list untouched", () => {
    // Given: a todo in another column
    const other = testTodo({ id: "z", position: 7 });
    // When
    const [result] = applyTodoOrder([other], ["a"]);
    // Then: the very same object comes back
    expect(result).toBe(other);
  });
});