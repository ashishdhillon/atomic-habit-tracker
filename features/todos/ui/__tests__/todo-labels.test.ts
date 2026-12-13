import { describe, expect, it } from "vitest";

import { dueLabel, estimateLabel, recurrenceLabel } from "../todos/todo-labels";

/** The short labels shown on todo rows and cards. */
describe("todo labels", () => {
  it.each([
    ["2030-01-09", "Today"],
    ["2030-01-10", "Tomorrow"],
    ["2030-01-08", "Yesterday"],
    ["2030-01-20", "Jan 20"],
  ])("due %s reads %s when today is 2030-01-09", (dueDate, label) => {
    // Given / When / Then
    expect(dueLabel(dueDate, "2030-01-09")).toBe(label);
  });

  it.each([
    [1, "1 min"],
    [59, "59 min"],
    [60, "1 h"],
    [90, "1 h 30 min"],
    [1440, "24 h"],
  ])("an estimate of %i minutes reads %s", (minutes, label) => {
    expect(estimateLabel(minutes)).toBe(label);
  });

  it("lists weekly repeat days Monday first", () => {
    // Given: Sunday, Thursday and Monday picked
    // When / Then: they read in week order
    expect(recurrenceLabel({ kind: "weekly", weekdays: [0, 4, 1] })).toBe("Weekly: Mon, Thu, Sun");
    expect(recurrenceLabel({ kind: "monthly", day: 31 })).toBe("Monthly: day 31");
    expect(recurrenceLabel({ kind: "daily" })).toBe("Daily");
  });
});
