import { describe, expect, it } from "vitest";

import { testTodo } from "@/lib/test/fixtures";
import type { Habit, WeeklyReview } from "@/lib/types";

import { buildIdentityProgress, identityOptions } from "../identity-progress";

function habit(id: string, identity: string, doneDays: string[] = []): Habit {
  return { id, name: `Habit ${id}`, identity, history: Object.fromEntries(doneDays.map((d) => [d, true])) } as Habit;
}

function review(weekStartKey: string, identities: string[]): WeeklyReview {
  return { weekStartKey, wentWell: "", smallestFix: "", identityVote: "", identities, createdAt: "", updatedAt: "" };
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

describe("identity progress: todos done", () => {
  const today = "2030-03-31";

  it("counts done todos linked to each identity, matching labels after trimming", () => {
    // Given: a runner habit with 2 votes, two done runner todos (one padded), an open one, and a done reader todo
    const todos = [
      testTodo({ id: "t1", status: "done", identities: ["a runner"] }),
      testTodo({ id: "t2", status: "done", identities: [" a runner "] }),
      testTodo({ id: "t3", status: "doing", identities: ["a runner"] }),
      testTodo({ id: "t4", status: "done", identities: ["a reader"] }),
    ];

    // When: progress is built with the todos
    const progress = buildIdentityProgress([habit("r", "a runner", ["2030-03-30", "2030-03-31"])], [], today, 8, todos);

    // Then: the runner shows 2 todos done and its votes stay at 2; the todo-only reader still gets a card
    expect(progress.find((item) => item.identity === "a runner")).toMatchObject({ todosDone: 2, totalVotes: 2 });
    expect(progress.find((item) => item.identity === "a reader")).toMatchObject({ todosDone: 1, totalVotes: 0 });
  });

  it("is zero when no todos are passed, leaving votes unchanged", () => {
    // Given: a habit with one vote and no todos
    // When: progress is built without todos
    const [progress] = buildIdentityProgress([habit("r", "a runner", ["2030-03-31"])], [], today);

    // Then: nothing is counted as done and the vote is still one
    expect(progress).toMatchObject({ todosDone: 0, totalVotes: 1 });
  });

  it("counts a todo once even if it lists the same identity twice", () => {
    // Given: a done todo that repeats a label (once padded)
    const todos = [testTodo({ status: "done", identities: ["a runner", "a runner "] })];

    // When
    const [progress] = buildIdentityProgress([habit("r", "a runner")], [], today, 8, todos);

    // Then
    expect(progress.todosDone).toBe(1);
  });
});

describe("identity progress: done todos that are not loaded", () => {
  const today = "2030-03-31";

  it("adds the server's counts of unloaded todos to the loaded done todos", () => {
    // Given: one loaded done runner todo, and 5 unloaded runner todos counted by the server
    const todos = [testTodo({ status: "done", completedOn: "2030-03-20", identities: ["a runner"] })];

    // When
    const progress = buildIdentityProgress([habit("r", "a runner")], [], today, 8, todos, { "a runner": 5 });

    // Then: the runner shows all 6, so the total does not shrink as old todos fall out of the window
    expect(progress[0]).toMatchObject({ identity: "a runner", todosDone: 6 });
  });

  it("shows an identity that only appears on unloaded todos", () => {
    // Given: no habits and no loaded todos for "a writer", but 3 unloaded done todos
    // When
    const progress = buildIdentityProgress([], [], today, 8, [], { "a writer": 3 });

    // Then: the writer still gets a card with its 3 todos
    expect(progress).toEqual([expect.objectContaining({ identity: "a writer", todosDone: 3, totalVotes: 0 })]);
  });

  it("counts a loaded old todo itself, so reopening it lowers the total", () => {
    // Given: an old done todo brought in by "Load older" (the store took it off the counts)
    const old = testTodo({ status: "done", completedOn: "2030-02-10", identities: ["a runner"] });
    const counts = { "a runner": 2 };
    const before = buildIdentityProgress([habit("r", "a runner")], [], today, 8, [old], counts)[0].todosDone;

    // When: it is reopened
    const after = buildIdentityProgress([habit("r", "a runner")], [], today, 8, [{ ...old, status: "todo", completedOn: null }], counts)[0]
      .todosDone;

    // Then: the total drops by one
    expect([before, after]).toEqual([3, 2]);
  });
});