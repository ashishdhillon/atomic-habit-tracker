import { describe, expect, it } from "vitest";

import { monthGrid, nextPickedDay, restOfWeek, shiftMonth } from "../editor/date-picks";

/**
 * Unit tests for the "On specific days" calendar maths: which days a month
 * view shows, the "this week" quick picks, and which picked day comes next.
 */

describe("the specific-days calendar", () => {
  it("shows whole Monday-to-Sunday weeks covering the month", () => {
    // Given: January 2030 starts on a Tuesday and ends on a Thursday
    // When: its grid is built
    const days = monthGrid("2030-01-01");
    // Then: it runs from Monday 31 Dec to Sunday 3 Feb, five full weeks
    expect(days[0]).toBe("2029-12-31");
    expect(days[days.length - 1]).toBe("2030-02-03");
    expect(days).toHaveLength(35);
  });

  it("moves between months across a year boundary", () => {
    // Given / When / Then: December's next month is January of the next year, and back
    expect(shiftMonth("2029-12-01", 1)).toBe("2030-01-01");
    expect(shiftMonth("2030-01-01", -1)).toBe("2029-12-01");
  });

  it("picks the rest of this week from today, with or without the weekend", () => {
    // Given: today is Thursday 10 January 2030
    // When / Then: every day runs to Sunday; weekdays stop at Friday; past days are left out
    expect(restOfWeek("2030-01-10", false)).toEqual(["2030-01-10", "2030-01-11", "2030-01-12", "2030-01-13"]);
    expect(restOfWeek("2030-01-10", true)).toEqual(["2030-01-10", "2030-01-11"]);
  });

  it("offers no weekdays when today is Sunday", () => {
    // Given / When / Then: on Sunday only Sunday is left, and it is not a weekday
    expect(restOfWeek("2030-01-13", true)).toEqual([]);
    expect(restOfWeek("2030-01-13", false)).toEqual(["2030-01-13"]);
  });

  it("makes the first picked day from today the next due day", () => {
    // Given: days picked before and after Wednesday
    const dates = ["2030-01-07", "2030-01-09", "2030-01-11"];
    // When / Then: from Wednesday it is Wednesday; from Thursday it is Friday;
    // when every pick is past, the last one is used
    expect(nextPickedDay(dates, "2030-01-09")).toBe("2030-01-09");
    expect(nextPickedDay(dates, "2030-01-10")).toBe("2030-01-11");
    expect(nextPickedDay(dates, "2030-02-01")).toBe("2030-01-11");
  });
});
