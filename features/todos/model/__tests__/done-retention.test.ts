import { describe, expect, it } from "vitest";

import {
  DONE_RETENTION_DAYS,
  ONE_OFF_SERIES,
  addCounts,
  doneRetentionCutoff,
  readCounts,
  summariseDoneTodos,
  summaryKey,
  type CompactableTodo,
} from "../done-retention";

const done = (patch: Partial<CompactableTodo> = {}): CompactableTodo => ({
  title: "Stretch",
  recurrence: null,
  completedOn: "2030-01-10",
  identities: [],
  habits: [],
  ...patch,
});

describe("done-todo retention", () => {
  it("keeps 90 days: the cutoff is exactly 90 days before today", () => {
    expect(DONE_RETENTION_DAYS).toBe(90);
    expect(doneRetentionCutoff("2030-04-01")).toBe("2030-01-01");
  });

  it("handles month and leap-year boundaries", () => {
    expect(doneRetentionCutoff("2028-05-29")).toBe("2028-02-29");
  });

  it("groups recurring todos by trimmed title and one-offs into one bucket", () => {
    expect(summaryKey(done({ recurrence: { kind: "daily" }, title: " Run " }))).toEqual({
      month: "2030-01",
      seriesKey: "repeat:Run",
      title: "Run",
    });
    expect(summaryKey(done({ title: "Buy shoes" }))).toEqual({ month: "2030-01", seriesKey: ONE_OFF_SERIES, title: null });
  });

  it("summarises per month and series, counting identities and habits once per todo", () => {
    const deltas = summariseDoneTodos([
      done({ recurrence: { kind: "daily" }, title: "Run", identities: ["a runner", " a runner "], habits: [{ habitId: "h1" }] }),
      done({ recurrence: { kind: "daily" }, title: "Run", completedOn: "2030-01-11", identities: ["a runner"] }),
      done({ recurrence: { kind: "daily" }, title: "Run", completedOn: "2030-02-01" }),
      done({ title: "Buy shoes", identities: ["", "  "] }),
    ]);
    expect(deltas).toEqual([
      { month: "2030-01", seriesKey: "repeat:Run", title: "Run", count: 2, identityCounts: { "a runner": 2 }, habitCounts: { h1: 1 } },
      { month: "2030-02", seriesKey: "repeat:Run", title: "Run", count: 1, identityCounts: {}, habitCounts: {} },
      { month: "2030-01", seriesKey: ONE_OFF_SERIES, title: null, count: 1, identityCounts: {}, habitCounts: {} },
    ]);
  });

  it("returns nothing for an empty batch", () => {
    expect(summariseDoneTodos([])).toEqual([]);
  });

  it("adds counts without mutating the original", () => {
    const base = { a: 1 };
    expect(addCounts(base, { a: 2, b: 1 })).toEqual({ a: 3, b: 1 });
    expect(base).toEqual({ a: 1 });
  });

  it("reads malformed stored counts as empty", () => {
    expect(readCounts(null)).toEqual({});
    expect(readCounts([1, 2])).toEqual({});
    expect(readCounts("x")).toEqual({});
    expect(readCounts({ a: 2, b: "3", c: -1, d: Number.NaN })).toEqual({ a: 2 });
  });
});
