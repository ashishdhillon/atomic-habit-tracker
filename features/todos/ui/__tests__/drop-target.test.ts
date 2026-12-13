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

  it("makes a card dropped on an empty column its only card", () => {
    // Given: Done is empty / When: a card is dropped on it / Then: it is the whole new order
    expect(resolveDrop(columns, "a", { id: "column:done", columnId: "done" })).toEqual({
      columnId: "done",
      index: 0,
      orderedIds: ["a"],
    });
  });

  it("puts a card dropped on another column's empty space at its bottom", () => {
    // Given: Doing holds d / When: a is dropped on the column / Then: the order is d, a
    expect(resolveDrop(columns, "a", { id: "column:doing", columnId: "doing" })).toMatchObject({
      columnId: "doing",
      orderedIds: ["d", "a"],
    });
  });

  it("puts a card dropped on another column's card just above that card", () => {
    // Given: d sits in Doing / When: b is dropped on d / Then: b goes above d
    expect(resolveDrop(columns, "b", { id: "d", columnId: "doing" })).toMatchObject({ orderedIds: ["b", "d"] });
  });

  it("reorders inside a column: moving down lands after the card, moving up lands before it", () => {
    // Given: a, b, c
    // When: a is dropped on b / Then: b, a, c
    expect(resolveDrop(columns, "a", { id: "b", columnId: "todo" })).toMatchObject({ orderedIds: ["b", "a", "c"] });
    // When: c is dropped on a / Then: c, a, b (no tie with a, whatever the stored numbers)
    expect(resolveDrop(columns, "c", { id: "a", columnId: "todo" })).toMatchObject({ orderedIds: ["c", "a", "b"] });
  });

  it("does nothing when a card is dropped back into its own column where it already is", () => {
    // Given: c is already last / When: dropped on its own column's empty space / Then: no move
    expect(resolveDrop(columns, "c", { id: "column:todo", columnId: "todo" })).toBeNull();
  });
});