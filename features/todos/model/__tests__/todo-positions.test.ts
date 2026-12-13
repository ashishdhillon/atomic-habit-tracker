import { describe, expect, it } from "vitest";

import { MAX_POSITION, positionAtEnd, positionForDrop } from "../todo-positions";

const col = (...positions: number[]) => positions.map((position) => ({ position }));

describe("positionForDrop", () => {
  it("puts the first card in an empty column at 0", () => {
    // Given: an empty column / When: a card is dropped / Then: it gets position 0
    expect(positionForDrop([], 0)).toBe(0);
  });

  it("puts a card dropped at the end one after the last card", () => {
    // Given: cards at 2 and 5 / When: dropped after them / Then: position 6
    expect(positionForDrop(col(2, 5), 2)).toBe(6);
  });

  it("puts a card dropped at the top one before the first, never below 0", () => {
    // Given: the first card is at 4 or 0 / When: dropped above it / Then: 3, or clamped to 0
    expect(positionForDrop(col(4, 9), 0)).toBe(3);
    expect(positionForDrop(col(0, 9), 0)).toBe(0);
  });

  it("puts a card between two neighbours halfway, or right after the upper one when there is no gap", () => {
    // Given: neighbours 2 and 10, then 3 and 4 / When: dropped between / Then: 6, then 4 (tie broken by age)
    expect(positionForDrop(col(2, 10), 1)).toBe(6);
    expect(positionForDrop(col(3, 4), 1)).toBe(4);
  });

  it("never goes above the maximum the server accepts", () => {
    // Given: the last card is already at the maximum / When: a card goes after it / Then: it stays at the maximum
    expect(positionForDrop(col(MAX_POSITION), 1)).toBe(MAX_POSITION);
  });
});

describe("positionAtEnd", () => {
  it("appends after the last card of the column", () => {
    // Given: a column ending at 7 / When: a todo is moved there by menu / Then: it lands at 8
    expect(positionAtEnd(col(1, 7))).toBe(8);
    expect(positionAtEnd([])).toBe(0);
  });
});
