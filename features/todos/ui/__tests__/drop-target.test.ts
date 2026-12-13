import { describe, expect, it } from "vitest";

import { testTodo } from "@/lib/test/fixtures";

import { resolveDrop } from "../dnd/drop-target";

/**
 * Unit tests for where a dragged card lands. Drag-and-drop itself cannot run
 * in jsdom (no layout), so the landing rules are tested here directly.
 */

const columns = [
  { id: "todo", todos: [testTodo({ id: "a", position: 0 }), testTodo({ id: "b", position: 10 }), testTodo({ id: "c", position: 20 })] },
  { id: "doing", todos: [testTodo({ id: "d", position: 4 })] },
  { id: "done", todos: [] },
];

describe("resolveDrop", () => {
  it("ignores a drop outside every column or onto the card itself", () => {
    // Given / When / Then: nothing to move
    expect(resolveDrop(columns, "a", null)).toBeNull();
    expect(resolveDrop(columns, "a", { id: "a", columnId: "todo" })).toBeNull();
    expect(resolveDrop(columns, "a", { id: "x", columnId: "nowhere" })).toBeNull();
  });

  it("puts a card dropped on an empty column at position 0", () => {
    // Given: Done is empty / When: a card is dropped on it / Then: it lands at 0
    expect(resolveDrop(columns, "a", { id: "column:done", columnId: "done" })).toEqual({ columnId: "done", position: 0 });
  });

  it("puts a card dropped on another column's empty space at its bottom", () => {
    // Given: Doing ends at 4 / When: dropped on the column / Then: it lands at 5
    expect(resolveDrop(columns, "a", { id: "column:doing", columnId: "doing" })).toEqual({ columnId: "doing", position: 5 });
  });

  it("puts a card dropped on another column's card just above that card", () => {
    // Given: d sits at 4 in Doing / When: b is dropped on d / Then: b goes just above (3)
    expect(resolveDrop(columns, "b", { id: "d", columnId: "doing" })).toEqual({ columnId: "doing", position: 3 });
  });

  it("reorders inside a column: moving down lands after the card, moving up lands before it", () => {
    // Given: a(0), b(10), c(20)
    // When: a is dropped on b / Then: a lands between b and c
    expect(resolveDrop(columns, "a", { id: "b", columnId: "todo" })).toEqual({ columnId: "todo", position: 15 });
    // When: c is dropped on a / Then: c lands above a (clamped to 0, ties go by age)
    expect(resolveDrop(columns, "c", { id: "a", columnId: "todo" })).toEqual({ columnId: "todo", position: 0 });
  });

  it("does nothing when a card is dropped back into its own column where it already is", () => {
    // Given: c is already last / When: dropped on its own column's empty space / Then: no move
    expect(resolveDrop(columns, "c", { id: "column:todo", columnId: "todo" })).toBeNull();
  });
});
