import { describe, expect, it } from "vitest";

import { backupTodoSchema } from "../backup-todos";

/**
 * A backup file is user-supplied, so the todo rows inside it must follow the
 * same rules as todos made in the app: real calendar dates, week allocations
 * that start on a Monday, and recurring todos that have a due date.
 */

const base = { id: "t1", title: "Book dentist", createdAt: "2030-01-01T09:00:00.000Z" };

describe("backup todo record", () => {
  it("accepts a well-formed recurring todo with a Monday week allocation", () => {
    // Given: a valid todo row as the app would export it
    const row = { ...base, dueDate: "2030-01-14", weekOf: "2030-01-14", recurrence: { kind: "daily" } };

    // When: it is validated
    const parsed = backupTodoSchema.safeParse(row);

    // Then: it restores unchanged
    expect(parsed.success).toBe(true);
  });

  it("rejects an impossible due date such as 30 February", () => {
    // Given / When: a due date that is not on the calendar
    const parsed = backupTodoSchema.safeParse({ ...base, dueDate: "2030-02-30" });
    // Then: the row is invalid
    expect(parsed.success).toBe(false);
  });

  it("rejects an impossible completion day", () => {
    // Given / When: a done todo completed on month 13
    const parsed = backupTodoSchema.safeParse({ ...base, status: "done", completedOn: "2030-13-01" });
    // Then: the row is invalid
    expect(parsed.success).toBe(false);
  });

  it("rejects a week allocation that does not start on a Monday", () => {
    // Given / When: a week allocation on a Wednesday (2030-01-09)
    const parsed = backupTodoSchema.safeParse({ ...base, weekOf: "2030-01-09" });
    // Then: the row is invalid
    expect(parsed.success).toBe(false);
  });

  it("rejects a recurring todo with no due date", () => {
    // Given / When: a weekly chore with nothing to schedule from
    const parsed = backupTodoSchema.safeParse({ ...base, recurrence: { kind: "weekly", weekdays: [1] } });
    // Then: the row is invalid, with the reason on the recurrence field
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(["recurrence"]);
  });

  it("rejects a done todo that has no completion day", () => {
    // Given / When: a done row with completedOn missing
    const parsed = backupTodoSchema.safeParse({ ...base, status: "done" });
    // Then: the row is invalid, instead of restoring as a done todo that shows nowhere
    expect(parsed.success).toBe(false);
  });

  it("accepts a done todo with its completion day", () => {
    // Given / When: a done row as the app exports it
    const parsed = backupTodoSchema.safeParse({ ...base, status: "done", completedOn: "2030-01-09" });
    // Then: it is valid
    expect(parsed.success).toBe(true);
  });
});
