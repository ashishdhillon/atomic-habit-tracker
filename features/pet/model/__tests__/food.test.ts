import { describe, expect, it } from "vitest";

import { earnedFoodFrom, FOOD_PER_HABIT, FOOD_PER_JOURNAL, FOOD_PER_TODO, MAX_TODO_FOOD_PER_DAY } from "../food";

/**
 * Food is the bridge between doing habits/journalling and feeding pets. These
 * tests pin the reward economy so it can't drift silently: habits are the primary
 * loop and reflective activities are a gentle bonus.
 */
describe("earnedFoodFrom", () => {
  it("awards FOOD_PER_HABIT for each completed habit", () => {
    // Given two completed habits and no journalling; Then food = 2 * FOOD_PER_HABIT
    expect(earnedFoodFrom({ habitsCompleted: 2, journalEntries: 0, habitJournals: 0, weeklyReviews: 0, todosCompleted: 0 }))
      .toBe(2 * FOOD_PER_HABIT);
  });

  it("awards FOOD_PER_JOURNAL for every reflective activity", () => {
    // Given one of each journalling source; Then food = 3 * FOOD_PER_JOURNAL
    expect(earnedFoodFrom({ habitsCompleted: 0, journalEntries: 1, habitJournals: 1, weeklyReviews: 1, todosCompleted: 0 }))
      .toBe(3 * FOOD_PER_JOURNAL);
  });

  it("sums habit and journalling food together", () => {
    // Given mixed activity; Then both sources contribute
    expect(earnedFoodFrom({ habitsCompleted: 1, journalEntries: 2, habitJournals: 0, weeklyReviews: 0, todosCompleted: 0 }))
      .toBe(FOOD_PER_HABIT + 2 * FOOD_PER_JOURNAL);
  });

  it("is zero when nothing was done", () => {
    expect(earnedFoodFrom({ habitsCompleted: 0, journalEntries: 0, habitJournals: 0, weeklyReviews: 0, todosCompleted: 0 })).toBe(0);
  });

  it("sets the headline feed power: completing a habit grants 3 feeds", () => {
    expect(FOOD_PER_HABIT).toBe(3);
  });
});

describe("todo food", () => {
  const none = { habitsCompleted: 0, journalEntries: 0, habitJournals: 0, weeklyReviews: 0 };

  it.each([
    [1, 1],
    [2, 2],
    [3, 3],
    [5, 3],
  ])("turns %i todos done today into %i food, capped at 3 a day", (todosCompleted, expected) => {
    // Given only todos were completed today
    // When today's food is totalled
    const food = earnedFoodFrom({ ...none, todosCompleted });
    // Then each todo is worth one food until the daily cap of 3
    expect(food).toBe(expected);
  });

  it("adds capped todo food on top of habit and journal food", () => {
    // Given one habit, one journal entry and five todos done today
    // When today's food is totalled
    const food = earnedFoodFrom({ ...none, habitsCompleted: 1, journalEntries: 1, todosCompleted: 5 });
    // Then habits and journalling count in full and todos add only the capped 3
    expect(food).toBe(FOOD_PER_HABIT + FOOD_PER_JOURNAL + MAX_TODO_FOOD_PER_DAY);
  });

  it("withdraws a todo's food when it is reopened", () => {
    // Given two todos were done, then one was reopened (so only one still counts)
    const before = earnedFoodFrom({ ...none, todosCompleted: 2 });
    // When today's food is totalled again
    const after = earnedFoodFrom({ ...none, todosCompleted: 1 });
    // Then exactly one todo's worth of food is gone
    expect(before - after).toBe(FOOD_PER_TODO);
  });
});