import type { CollisionDetection } from "@dnd-kit/core";
import { describe, expect, it, vi } from "vitest";

const { pointerWithin, closestCorners } = vi.hoisted(() => ({
  pointerWithin: vi.fn(),
  closestCorners: vi.fn(() => [{ id: "nearest" }]),
}));
vi.mock("@dnd-kit/core", () => ({ pointerWithin, closestCorners }));

import { pointerFirstCollision } from "../dnd/drag-config";

/**
 * Unit tests for what a dragged card counts as being over. The dnd-kit maths
 * needs real layout, so its two strategies are stubbed and only our choice
 * between them is tested.
 */

type Args = Parameters<CollisionDetection>[0];
const withPointer = { pointerCoordinates: { x: 10, y: 10 } } as unknown as Args;

describe("pointerFirstCollision", () => {
  it("prefers the card under the pointer over the column around it", () => {
    // Given: the pointer is over a column and a card in it
    pointerWithin.mockReturnValueOnce([{ id: "column:doing" }, { id: "card-1" }]);
    // When / Then: the card wins
    expect(pointerFirstCollision(withPointer)).toEqual([{ id: "card-1" }]);
  });

  it("is over nothing when the pointer is outside every column, so the drop cancels", () => {
    // Given: nothing is under the pointer
    pointerWithin.mockReturnValueOnce([]);
    // When / Then: no target, rather than the nearest card somewhere else
    expect(pointerFirstCollision(withPointer)).toEqual([]);
  });

  it("falls back to the nearest corners for a keyboard drag", () => {
    // Given / When: no pointer at all / Then: the nearest target is used
    expect(pointerFirstCollision({ pointerCoordinates: null } as unknown as Args)).toEqual([{ id: "nearest" }]);
  });
});
