import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { possibleUserDays, userDayKey } from "@/lib/server/user-day";

/**
 * The days the page preloads pet feeds for must be exactly the days a feed
 * can be booked on, so the browser always finds its own day in the snapshot.
 */

describe("possible user days", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-01-09T23:30:00.000Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("lists the server's UTC yesterday, today and tomorrow", () => {
    // Given / When: it is 9 January (UTC) on the server
    // Then
    expect(possibleUserDays()).toEqual(["2030-01-08", "2030-01-09", "2030-01-10"]);
  });

  it("matches every day a feed or completion can be booked on", () => {
    // Given / When / Then: each preloaded day is accepted as the user's day as is
    for (const day of possibleUserDays()) expect(userDayKey(day)).toBe(day);
  });
});