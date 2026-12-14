import { describe, expect, it } from "vitest";

import { nextDueDate, isRecurring, occurrencesBetween } from "../recurrence";

// Calendar reference used below (all verified):
// 2030-01-07 is a Monday, 2030-01-13 a Sunday; 2028 is a leap year.

describe("recurring todo schedule (nextDueDate)", () => {
  describe("daily chores", () => {
    it("is due again the following day", () => {
      // Given: a daily chore due on a Monday
      // When: the next occurrence is scheduled
      const next = nextDueDate({ kind: "daily" }, "2030-01-07");
      // Then: it is due on Tuesday
      expect(next).toBe("2030-01-08");
    });

    it("rolls over the end of a month and a year", () => {
      // Given: daily chores due on the last day of a month and of a year
      // When / Then: the next occurrence lands on the first of the next month/year
      expect(nextDueDate({ kind: "daily" }, "2030-01-31")).toBe("2030-02-01");
      expect(nextDueDate({ kind: "daily" }, "2030-12-31")).toBe("2031-01-01");
    });

    it("lands on Feb 29 in a leap year", () => {
      // Given: a daily chore due on Feb 28 of a leap year
      // When / Then: the next day is the leap day
      expect(nextDueDate({ kind: "daily" }, "2028-02-28")).toBe("2028-02-29");
    });
  });

  describe("weekly chores", () => {
    it("repeats every Monday one week later (spec: complete a weekly todo)", () => {
      // Given: a chore recurring every Monday (1), due this Monday
      // When: this occurrence is completed
      const next = nextDueDate({ kind: "weekly", weekdays: [1] }, "2030-01-07");
      // Then: the next occurrence is due next Monday
      expect(next).toBe("2030-01-14");
    });

    it("picks the next listed weekday in the same week", () => {
      // Given: a chore on Monday, Wednesday and Friday, due Monday
      // When / Then: the next one is Wednesday
      expect(nextDueDate({ kind: "weekly", weekdays: [1, 3, 5] }, "2030-01-07")).toBe("2030-01-09");
      // And from Wednesday the next one is Friday
      expect(nextDueDate({ kind: "weekly", weekdays: [1, 3, 5] }, "2030-01-09")).toBe("2030-01-11");
    });

    it("wraps past the weekend into the following week", () => {
      // Given: a Mon/Wed/Fri chore due on Friday
      // When / Then: the next occurrence is the following Monday
      expect(nextDueDate({ kind: "weekly", weekdays: [5, 1, 3] }, "2030-01-11")).toBe("2030-01-14");
    });

    it("treats Sunday (0) as a normal weekday after Saturday", () => {
      // Given: a Saturday/Sunday chore due on Saturday
      // When / Then: the next occurrence is the next day, Sunday
      expect(nextDueDate({ kind: "weekly", weekdays: [0, 6] }, "2030-01-12")).toBe("2030-01-13");
    });

    it("never schedules the same day it was due", () => {
      // Given: a chore listing every weekday, due Monday
      // When / Then: the next occurrence is strictly later (Tuesday)
      expect(nextDueDate({ kind: "weekly", weekdays: [0, 1, 2, 3, 4, 5, 6] }, "2030-01-07")).toBe("2030-01-08");
    });

    it("schedules from the due date even when it is off-pattern", () => {
      // Given: a Friday-only chore whose due date was moved to a Tuesday
      // When / Then: the next occurrence is that week's Friday
      expect(nextDueDate({ kind: "weekly", weekdays: [5] }, "2030-01-08")).toBe("2030-01-11");
    });

    it("ignores repeated weekdays", () => {
      // Given: a chore with a duplicated weekday
      // When / Then: it still repeats weekly on that day
      expect(nextDueDate({ kind: "weekly", weekdays: [1, 1] }, "2030-01-07")).toBe("2030-01-14");
    });

    it("rolls over into a new year", () => {
      // Given: a Wednesday chore due on Tuesday 2030-12-31
      // When / Then: the next occurrence is Wednesday 2031-01-01
      expect(nextDueDate({ kind: "weekly", weekdays: [3] }, "2030-12-31")).toBe("2031-01-01");
    });
  });

  describe("monthly chores", () => {
    it("falls on the last day of February when the 31st is asked for (spec: short month)", () => {
      // Given: a chore monthly on the 31st, completed on Jan 31 of a non-leap year
      // When / Then: the next occurrence is Feb 28
      expect(nextDueDate({ kind: "monthly", day: 31 }, "2030-01-31")).toBe("2030-02-28");
    });

    it("falls on Feb 29 in a leap year", () => {
      // Given: a chore monthly on the 31st, due Jan 31 of the leap year 2028
      // When / Then: the next occurrence is Feb 29
      expect(nextDueDate({ kind: "monthly", day: 31 }, "2028-01-31")).toBe("2028-02-29");
    });

    it("returns to the requested day after a short month", () => {
      // Given: a 31st-of-the-month chore that was clamped to Feb 28
      // When / Then: March goes back to the 31st
      expect(nextDueDate({ kind: "monthly", day: 31 }, "2030-02-28")).toBe("2030-03-31");
      // And a 30-day month clamps again
      expect(nextDueDate({ kind: "monthly", day: 31 }, "2030-03-31")).toBe("2030-04-30");
    });

    it("clamps the 30th only in February", () => {
      // Given: a chore monthly on the 30th
      // When / Then: January 30 is followed by Feb 28, then March 30
      expect(nextDueDate({ kind: "monthly", day: 30 }, "2030-01-30")).toBe("2030-02-28");
      expect(nextDueDate({ kind: "monthly", day: 30 }, "2030-02-28")).toBe("2030-03-30");
    });

    it("keeps an ordinary day of the month", () => {
      // Given: a chore monthly on the 15th
      // When / Then: it repeats on the 15th of the next month
      expect(nextDueDate({ kind: "monthly", day: 15 }, "2030-01-15")).toBe("2030-02-15");
    });

    it("uses this month's day when it is still ahead of the due date", () => {
      // Given: a chore monthly on the 31st whose occurrence was due earlier, on Jan 15
      // When / Then: the next occurrence is Jan 31 rather than skipping a month
      expect(nextDueDate({ kind: "monthly", day: 31 }, "2030-01-15")).toBe("2030-01-31");
    });

    it("rolls December over into January of the next year", () => {
      // Given: monthly chores due in December
      // When / Then: the next occurrence is in January of the following year
      expect(nextDueDate({ kind: "monthly", day: 31 }, "2030-12-31")).toBe("2031-01-31");
      expect(nextDueDate({ kind: "monthly", day: 1 }, "2030-12-01")).toBe("2031-01-01");
    });
  });

  describe("invalid input", () => {
    it("rejects a malformed or impossible due date", () => {
      // Given: due dates that are not real YYYY-MM-DD days
      // When / Then: scheduling refuses them
      expect(() => nextDueDate({ kind: "daily" }, "2030-1-7")).toThrow(RangeError);
      expect(() => nextDueDate({ kind: "daily" }, "2030-02-30")).toThrow(RangeError);
      expect(() => nextDueDate({ kind: "monthly", day: 5 }, "not-a-date")).toThrow(RangeError);
    });

    it("rejects a weekly rule with no valid weekday", () => {
      // Given: weekly rules with no weekdays, or only out-of-range ones
      // When / Then: scheduling refuses them instead of looping
      expect(() => nextDueDate({ kind: "weekly", weekdays: [] }, "2030-01-07")).toThrow(RangeError);
      expect(() => nextDueDate({ kind: "weekly", weekdays: [7, -1] }, "2030-01-07")).toThrow(RangeError);
    });

    it("rejects a monthly day outside 1-31", () => {
      // Given: monthly rules for day 0 and day 32
      // When / Then: scheduling refuses them
      expect(() => nextDueDate({ kind: "monthly", day: 0 }, "2030-01-07")).toThrow(RangeError);
      expect(() => nextDueDate({ kind: "monthly", day: 32 }, "2030-01-07")).toThrow(RangeError);
    });
  });

  describe("todos scheduled on specific days", () => {
    const dates = { kind: "dates" as const, dates: ["2030-01-07", "2030-01-09", "2030-01-20"] };

    it("comes back on the next picked day, skipping the days in between", () => {
      // Given: a todo picked for Mon 7th, Wed 9th and Sun 20th, finished on the 7th
      // When / Then: the next one is the 9th, and after that the 20th
      expect(nextDueDate(dates, "2030-01-07")).toBe("2030-01-09");
      expect(nextDueDate(dates, "2030-01-09")).toBe("2030-01-20");
    });

    it("ends the series after the last picked day", () => {
      // Given: the same todo finished on its last day
      // When / Then: there is no next occurrence
      expect(nextDueDate(dates, "2030-01-20")).toBeNull();
    });
  });
});

describe("occurrences inside a date range (occurrencesBetween)", () => {
  it("lists only the days of the rule that fall inside the range", () => {
    // Given: a weekly Mon/Thu rule starting before the range
    // When: the days from Wed 9th to Sun 13th are listed
    const days = occurrencesBetween({ kind: "weekly", weekdays: [1, 4] }, "2030-01-07", "2030-01-09", "2030-01-13");
    // Then: only Thursday the 10th is inside
    expect(days).toEqual(["2030-01-10"]);
  });

  it("stops when a specific-days series runs out", () => {
    // Given: two picked days, one before and one inside the range
    const days = occurrencesBetween({ kind: "dates", dates: ["2030-01-01", "2030-01-08"] }, "2030-01-01", "2030-01-07", "2030-01-13");
    // Then: only the day inside the range is listed
    expect(days).toEqual(["2030-01-08"]);
  });

  it("still lists this week's days for a daily chore overdue by more than a year", () => {
    // Given: a daily chore first due in 2028, about two years before the range
    // When: the week of Mon 7th to Sun 13th January 2030 is listed
    const days = occurrencesBetween({ kind: "daily" }, "2028-01-01", "2030-01-07", "2030-01-13");
    // Then: every day of that week is shown
    expect(days).toEqual(["2030-01-07", "2030-01-08", "2030-01-09", "2030-01-10", "2030-01-11", "2030-01-12", "2030-01-13"]);
  });
});

describe("recurring todo detection", () => {
  it("treats a todo with a recurrence rule as recurring and one without as one-off", () => {
    // Given: a chore and a one-off todo
    // When / Then: only the chore is recurring
    expect(isRecurring({ recurrence: { kind: "daily" } })).toBe(true);
    expect(isRecurring({ recurrence: null })).toBe(false);
  });
});
