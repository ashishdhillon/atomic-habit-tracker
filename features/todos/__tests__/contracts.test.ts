import { describe, expect, it } from "vitest";

import { todoCreateSchema, todoMoveSchema, todoUpdateSchema } from "../contracts";

/** Did validation accept this new-todo payload? */
const createOk = (input: Record<string, unknown>) => todoCreateSchema.safeParse({ title: "Lay out running kit", ...input }).success;

describe("todo input validation", () => {
  describe("a new todo", () => {
    it("fills in the defaults for a title-only todo (spec: create with a valid title)", () => {
      // Given: only a title
      // When: the payload is validated
      const todo = todoCreateSchema.parse({ title: "  Lay out running kit  " });
      // Then: it is an open, plain todo with the title trimmed
      expect(todo).toEqual({
        title: "Lay out running kit",
        notes: "",
        status: "todo",
        favorite: false,
        dueDate: null,
        weekOf: null,
        estimateMinutes: null,
        recurrence: null,
        habitIds: [],
        identities: [],
      });
    });

    it("cannot be created already done", () => {
      // Given / When / Then: "done" is reached only by completing a todo
      expect(createOk({ status: "done" })).toBe(false);
      expect(createOk({ status: "doing" })).toBe(true);
    });
  });

  describe("title limits", () => {
    it("rejects an empty or whitespace-only title", () => {
      // Given / When / Then: a blank title is not saved
      expect(createOk({ title: "" })).toBe(false);
      expect(createOk({ title: "   \t " })).toBe(false);
    });

    it("accepts titles of 1 and 120 characters", () => {
      // Given / When / Then: both ends of the allowed range pass
      expect(createOk({ title: "a" })).toBe(true);
      expect(createOk({ title: "a".repeat(120) })).toBe(true);
    });

    it("rejects a 121-character title with a message about the limit", () => {
      // Given: a title one character over the limit
      const result = todoCreateSchema.safeParse({ title: "a".repeat(121) });
      // When / Then: it fails and explains the 120-character limit
      expect(result.success).toBe(false);
      expect(result.error?.issues[0].message).toContain("120");
    });

    it("measures the limit after trimming surrounding spaces", () => {
      // Given: 120 characters padded with spaces
      // When / Then: it is accepted
      expect(createOk({ title: `  ${"a".repeat(120)}  ` })).toBe(true);
    });
  });

  describe("notes limits", () => {
    it("accepts 2000 characters of notes and rejects 2001", () => {
      // Given / When / Then: the 2000-character limit is inclusive
      expect(createOk({ notes: "n".repeat(2000) })).toBe(true);
      expect(createOk({ notes: "n".repeat(2001) })).toBe(false);
    });
  });

  describe("time estimate", () => {
    it("accepts whole minutes from 1 to 1440", () => {
      // Given / When / Then: both ends pass, and no estimate is fine too
      expect(createOk({ estimateMinutes: 1 })).toBe(true);
      expect(createOk({ estimateMinutes: 1440 })).toBe(true);
      expect(createOk({ estimateMinutes: null })).toBe(true);
    });

    it("rejects 0, 1441 and fractional minutes", () => {
      // Given / When / Then: out-of-range or non-whole estimates fail
      expect(createOk({ estimateMinutes: 0 })).toBe(false);
      expect(createOk({ estimateMinutes: 1441 })).toBe(false);
      expect(createOk({ estimateMinutes: 2.5 })).toBe(false);
    });
  });

  describe("dates and week allocation", () => {
    it("accepts a real YYYY-MM-DD due date", () => {
      // Given / When / Then: a valid date passes
      expect(createOk({ dueDate: "2030-01-09" })).toBe(true);
      expect(createOk({ dueDate: "2028-02-29" })).toBe(true);
    });

    it("rejects badly formatted or impossible due dates", () => {
      // Given / When / Then: wrong shapes and non-existent days fail
      expect(createOk({ dueDate: "2030-1-9" })).toBe(false);
      expect(createOk({ dueDate: "09/01/2030" })).toBe(false);
      expect(createOk({ dueDate: "2030-02-30" })).toBe(false);
      expect(createOk({ dueDate: "2030-02-29" })).toBe(false);
    });

    it("only accepts a Monday as the week allocation", () => {
      // Given: Monday 2030-01-07 and Wednesday 2030-01-09
      // When / Then: the Monday passes, the Wednesday fails
      expect(createOk({ weekOf: "2030-01-07" })).toBe(true);
      expect(createOk({ weekOf: "2030-01-09" })).toBe(false);
      expect(createOk({ weekOf: "2030-13-07" })).toBe(false);
    });
  });

  describe("recurrence", () => {
    it("requires a due date on a recurring todo", () => {
      // Given: a daily chore without a due date
      const result = todoCreateSchema.safeParse({ title: "Water plants", recurrence: { kind: "daily" } });
      // When / Then: it is rejected with a due-date message
      expect(result.success).toBe(false);
      expect(result.error?.issues[0].message).toMatch(/due date/i);
      // And with a due date it is accepted
      expect(createOk({ recurrence: { kind: "daily" }, dueDate: "2030-01-09" })).toBe(true);
    });

    it("requires at least one weekday for a weekly chore", () => {
      // Given / When / Then: an empty weekday list fails
      expect(createOk({ dueDate: "2030-01-07", recurrence: { kind: "weekly", weekdays: [] } })).toBe(false);
    });

    it("rejects weekdays outside 0-6", () => {
      // Given / When / Then: 7 and -1 are not weekdays
      expect(createOk({ dueDate: "2030-01-07", recurrence: { kind: "weekly", weekdays: [7] } })).toBe(false);
      expect(createOk({ dueDate: "2030-01-07", recurrence: { kind: "weekly", weekdays: [-1] } })).toBe(false);
    });

    it("stores weekly weekdays de-duplicated and in order", () => {
      // Given: repeated, unordered weekdays
      const todo = todoCreateSchema.parse({
        title: "Bins out",
        dueDate: "2030-01-07",
        recurrence: { kind: "weekly", weekdays: [5, 1, 5, 3, 1] },
      });
      // When / Then: each weekday is kept once, Sunday-first order
      expect(todo.recurrence).toEqual({ kind: "weekly", weekdays: [1, 3, 5] });
    });

    it("stores picked days de-duplicated and in date order, and rejects fake dates or an empty list", () => {
      // Given: repeated, unordered picked days
      const todo = todoCreateSchema.parse({
        title: "Gym",
        dueDate: "2030-01-07",
        recurrence: { kind: "dates", dates: ["2030-01-11", "2030-01-07", "2030-01-11"] },
      });
      // When / Then: each day is kept once, earliest first; bad lists are refused
      expect(todo.recurrence).toEqual({ kind: "dates", dates: ["2030-01-07", "2030-01-11"] });
      expect(createOk({ dueDate: "2030-01-07", recurrence: { kind: "dates", dates: [] } })).toBe(false);
      expect(createOk({ dueDate: "2030-01-07", recurrence: { kind: "dates", dates: ["2030-02-30"] } })).toBe(false);
    });

    it("accepts monthly days 1 and 31 and rejects 0 and 32", () => {
      // Given / When / Then: the 1-31 range is inclusive
      const monthly = (day: number) => createOk({ dueDate: "2030-01-07", recurrence: { kind: "monthly", day } });
      expect(monthly(1)).toBe(true);
      expect(monthly(31)).toBe(true);
      expect(monthly(0)).toBe(false);
      expect(monthly(32)).toBe(false);
    });

    it("rejects an unknown recurrence kind", () => {
      // Given / When / Then: only daily, weekly and monthly exist
      expect(createOk({ dueDate: "2030-01-07", recurrence: { kind: "yearly" } })).toBe(false);
    });
  });

  describe("habit and identity links", () => {
    it("stores each linked habit and identity once", () => {
      // Given: repeated habit ids and identity labels
      const todo = todoCreateSchema.parse({
        title: "Book shoe fitting",
        habitIds: ["habit_run", "habit_read", "habit_run"],
        identities: ["a runner", " a runner ", "a reader"],
      });
      // When / Then: duplicates (after trimming) are dropped, order kept
      expect(todo.habitIds).toEqual(["habit_run", "habit_read"]);
      expect(todo.identities).toEqual(["a runner", "a reader"]);
    });

    it("rejects blank habit ids and identity labels", () => {
      // Given / When / Then: empty strings are not valid links
      expect(createOk({ habitIds: [""] })).toBe(false);
      expect(createOk({ identities: ["  "] })).toBe(false);
    });
  });

  describe("an edit", () => {
    it("accepts a partial edit of notes and favourite (spec: edit notes and favourite)", () => {
      // Given / When: only notes and favourite are sent
      const patch = todoUpdateSchema.parse({ notes: "Shoes by the door", favorite: true });
      // Then: only those fields are present
      expect(patch).toEqual({ notes: "Shoes by the door", favorite: true });
    });

    it("applies the same limits as creation", () => {
      // Given / When / Then: the title and estimate rules still hold
      expect(todoUpdateSchema.safeParse({ title: " " }).success).toBe(false);
      expect(todoUpdateSchema.safeParse({ estimateMinutes: 1441 }).success).toBe(false);
    });

    it("rejects turning on recurrence while clearing the due date", () => {
      // Given / When / Then: a recurring edit that removes the due date fails
      expect(todoUpdateSchema.safeParse({ recurrence: { kind: "daily" }, dueDate: null }).success).toBe(false);
      // And clearing recurrence together with the date is fine
      expect(todoUpdateSchema.safeParse({ recurrence: null, dueDate: null }).success).toBe(true);
    });
  });

  describe("a move", () => {
    it("accepts a status change, a position and a day", () => {
      // Given / When / Then: a Board/Week move payload passes
      expect(todoMoveSchema.safeParse({ status: "doing", position: 0, dueDate: "2030-01-10" }).success).toBe(true);
    });

    it("rejects an unknown status, a negative position and a non-Monday week", () => {
      // Given / When / Then: each bad field fails
      expect(todoMoveSchema.safeParse({ status: "archived" }).success).toBe(false);
      expect(todoMoveSchema.safeParse({ position: -1 }).success).toBe(false);
      expect(todoMoveSchema.safeParse({ weekOf: "2030-01-08" }).success).toBe(false);
    });
  });
});
