import { describe, expect, it } from "vitest";

import type { Habit, WeeklyReview } from "@/lib/types";

import { buildIdentityProgress, identityOptions } from "../identity-progress";

function habit(id: string, identity: string, doneDays: string[] = []): Habit {
  return { id, name: `Habit ${id}`, identity, history: Object.fromEntries(doneDays.map((d) => [d, true])) } as Habit;
}

function review(weekStartKey: string, identities: string[]): WeeklyReview {
  return { weekStartKey, wentWell: "", smallestFix: "", identityVote: "", identities, updatedAt: "" };
}

describe("identityOptions", () => {
  it("lists each trimmed habit identity once, skips blanks, and keeps previously selected labels", () => {
    // Given: duplicate, padded and blank identities plus a selection no habit uses any more
    const habits = [habit("a", "a reader"), habit("b", " a reader "), habit("c", "  "), habit("d", "a runner")];

    // When / Then
    expect(identityOptions(habits, ["a retired identity"])).toEqual(["a reader", "a runner", "a retired identity"]);
  });
});

describe("buildIdentityProgress", () => {
  const today = "2030-03-31";

  it("groups habits and votes per identity, ranked by total votes", () => {
    // Given: two reader habits and one runner habit; a missed day is not a vote
    const reader1 = habit("r1", "a reader", ["2030-03-30", "2030-03-31"]);
    const reader2 = habit("r2", "a reader", ["2030-03-29"]);
    const runner = { ...habit("u1", "a runner", ["2030-03-31"]), history: { "2030-03-31": true, "2030-03-30": false } };

    // When
    const [first, second] = buildIdentityProgress([runner, reader1, reader2], [], today);

    // Then: readers lead with 3 votes, their habits sorted by votes
    expect(first.identity).toBe("a reader");
    expect(first.totalVotes).toBe(3);
    expect(first.habits.map((item) => [item.habit.id, item.votes])).toEqual([
      ["r1", 2],
      ["r2", 1],
    ]);
    expect(second).toMatchObject({ identity: "a runner", totalVotes: 1 });
  });

  it("buckets votes into 8 rolling weeks ending today, oldest first, ignoring older votes", () => {
    // Given: votes on the first and last day of the current week, one in the oldest week, one before it
    const h = habit("a", "a reader", ["2030-03-25", "2030-03-31", "2030-02-04", "2030-02-03"]);

    // When
    const [progress] = buildIdentityProgress([h], [], today);

    // Then: the current week (Mar 25-31) is last, the oldest (Feb 4-10) first
    expect(progress.weekly).toHaveLength(8);
    expect(progress.weekly[7]).toEqual({ weekStartKey: "2030-03-25", votes: 2 });
    expect(progress.weekly[0]).toEqual({ weekStartKey: "2030-02-04", votes: 1 });
    expect(progress.weekly.reduce((sum, week) => sum + week.votes, 0)).toBe(3);
    expect(progress.totalVotes).toBe(4);
  });

  it("links reviews that selected an identity, newest first, including identities with no habit left", () => {
    // Given: reviews referencing a live identity and one whose habit was removed
    const reviews = [
      review("2030-03-11", ["a reader"]),
      review("2030-03-25", ["a reader", "a retired identity"]),
      review("2030-03-18", []),
    ];

    // When
    const progress = buildIdentityProgress([habit("a", "a reader")], reviews, today);

    // Then
    const reader = progress.find((item) => item.identity === "a reader")!;
    expect(reader.reviews.map((item) => item.weekStartKey)).toEqual(["2030-03-25", "2030-03-11"]);
    const retired = progress.find((item) => item.identity === "a retired identity")!;
    expect(retired).toMatchObject({ habits: [], totalVotes: 0 });
    expect(retired.reviews).toHaveLength(1);
  });

  it("returns nothing when there are no habits or linked reviews", () => {
    // Given / When: no habits and a review with no identities
    // Then: there is nothing to track
    expect(buildIdentityProgress([], [review("2030-03-25", [])], today)).toEqual([]);
  });
});
