import { describe, expect, it } from "vitest";

import type { TodoRecurrence, TodoStatus } from "@/lib/types";

import { canAddOpen, capReason, countOpenTodos } from "../todo-caps";

/** Build `count` minimal todos with the same status and recurrence. */
function todos(count: number, status: TodoStatus = "todo", recurrence: TodoRecurrence | null = null) {
  return Array.from({ length: count }, () => ({ status, recurrence }));
}

const daily: TodoRecurrence = { kind: "daily" };

describe("todo caps", () => {
  describe("the 50-open cap", () => {
    it("allows a new todo when the user has 49 open", () => {
      // Given: 49 open todos
      // When / Then: one more can be added
      expect(canAddOpen(todos(49))).toBe(true);
    });

    it("refuses a new todo at exactly 50 open", () => {
      // Given: 50 open todos
      // When: another is added
      // Then: it is refused with the open-cap reason
      expect(canAddOpen(todos(50))).toBe(false);
      expect(capReason(countOpenTodos(todos(50)), { open: true, recurring: false })).toBe("open_cap");
    });

    it("refuses a new todo above the cap (51 open, e.g. legacy data)", () => {
      // Given: 51 open todos
      // When / Then: still refused
      expect(canAddOpen(todos(51))).toBe(false);
    });

    it("counts both 'to do' and 'doing' as open", () => {
      // Given: 25 to-do and 25 doing todos
      // When / Then: the user is at the cap
      expect(canAddOpen([...todos(25, "todo"), ...todos(25, "doing")])).toBe(false);
    });

    it("never counts done todos", () => {
      // Given: 49 open todos and 100 done ones
      // When / Then: one more can still be added (spec: completing frees a slot)
      expect(countOpenTodos([...todos(49), ...todos(100, "done")])).toEqual({ open: 49, recurring: 0 });
      expect(canAddOpen([...todos(49), ...todos(100, "done", daily)])).toBe(true);
    });

    it("allows a first todo for a brand-new user", () => {
      // Given: no todos at all
      // When / Then: adding is allowed, recurring or not
      expect(canAddOpen([])).toBe(true);
      expect(canAddOpen([], true)).toBe(true);
    });
  });

  describe("the 10-recurring cap", () => {
    it("allows a recurring todo at 9 open recurring", () => {
      // Given: 9 open recurring todos
      // When / Then: a tenth recurring todo is allowed
      expect(canAddOpen(todos(9, "todo", daily), true)).toBe(true);
    });

    it("refuses a recurring todo at 10 open recurring", () => {
      // Given: 10 open recurring todos
      // When: an eleventh recurring todo is added
      // Then: it is refused with the recurring-cap reason
      expect(canAddOpen(todos(10, "todo", daily), true)).toBe(false);
      expect(capReason(countOpenTodos(todos(10, "todo", daily)), { open: true, recurring: true })).toBe("recurring_cap");
    });

    it("refuses a recurring todo at 11 open recurring", () => {
      // Given: 11 open recurring todos
      // When / Then: still refused
      expect(canAddOpen(todos(11, "doing", daily), true)).toBe(false);
    });

    it("still allows a one-off todo when the recurring cap is full", () => {
      // Given: 10 open recurring todos
      // When / Then: a non-recurring todo can still be added
      expect(canAddOpen(todos(10, "todo", daily), false)).toBe(true);
    });

    it("counts recurring todos toward the 50-open cap", () => {
      // Given: 40 one-off and 10 recurring open todos (50 open in total)
      const list = [...todos(40), ...todos(10, "todo", daily)];
      // When / Then: the counts include the recurring ones and a one-off add is refused by the open cap
      expect(countOpenTodos(list)).toEqual({ open: 50, recurring: 10 });
      expect(capReason(countOpenTodos(list), { open: true, recurring: false })).toBe("open_cap");
    });

    it("reports the open cap first when both caps are full", () => {
      // Given: 50 open todos, 10 of them recurring
      const counts = { open: 50, recurring: 10 };
      // When / Then: adding a recurring todo reports the 50-open limit
      expect(capReason(counts, { open: true, recurring: true })).toBe("open_cap");
    });

    it("ignores done recurring todos", () => {
      // Given: 9 open recurring and 5 completed recurring occurrences
      // When / Then: another recurring todo is allowed
      expect(canAddOpen([...todos(9, "todo", daily), ...todos(5, "done", daily)], true)).toBe(true);
    });

    it("checks only the recurring cap when an open todo is edited to recur", () => {
      // Given: 50 open todos with 9 recurring
      // When: an existing open todo starts recurring (no new open todo)
      // Then: the edit is allowed; at 10 recurring it is refused
      expect(capReason({ open: 50, recurring: 9 }, { open: false, recurring: true })).toBeNull();
      expect(capReason({ open: 50, recurring: 10 }, { open: false, recurring: true })).toBe("recurring_cap");
    });
  });
});
