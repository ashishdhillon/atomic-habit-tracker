import { describe, expect, it } from "vitest";

import { testTodo } from "@/lib/test/fixtures";

import {
  addScheduledDay,
  isScheduledOn,
  moveScheduledDay,
  passesOpenDay,
  removeScheduledDay,
  skipOccurrence,
} from "../todo-schedule";

// 2030-01-07 is a Monday.
const MON = "2030-01-07";
const WED = "2030-01-09";
const FRI = "2030-01-11";

describe("picking days for a todo on the Week view", () => {
  it("gives an undated todo the picked day as its due date", () => {
    // Given: a todo with no date
    // When: Wednesday is picked for it
    // Then: it simply becomes due on Wednesday (no repeat)
    expect(addScheduledDay(testTodo({}), WED)).toEqual({ dueDate: WED, recurrence: null });
  });

  it("keeps one todo (no copy) when a second day is picked", () => {
    // Given: a todo due Monday
    // When: Friday is picked as well
    const patch = addScheduledDay(testTodo({ dueDate: MON }), FRI);
    // Then: it is still due Monday and will come back on Friday
    expect(patch).toEqual({ dueDate: MON, recurrence: { kind: "dates", dates: [MON, FRI] } });
  });

  it("makes an earlier picked day the next due day", () => {
    // Given: a todo picked for Wednesday and Friday
    const todo = testTodo({ dueDate: WED, recurrence: { kind: "dates", dates: [WED, FRI] } });
    // When: Monday is added
    // Then: Monday comes first
    expect(addScheduledDay(todo, MON)).toEqual({ dueDate: MON, recurrence: { kind: "dates", dates: [MON, WED, FRI] } });
  });

  it("does nothing for a day already picked or a todo that repeats by a rule", () => {
    // Given: a todo due Monday and a weekly chore
    // When / Then: neither is changed by the picker
    expect(addScheduledDay(testTodo({ dueDate: MON }), MON)).toBeNull();
    expect(addScheduledDay(testTodo({ dueDate: MON, recurrence: { kind: "weekly", weekdays: [1] } }), WED)).toBeNull();
  });

  it("moves the todo on to its next day when today's day is taken off", () => {
    // Given: a todo picked for Monday, Wednesday and Friday, due Monday
    const todo = testTodo({ dueDate: MON, recurrence: { kind: "dates", dates: [MON, WED, FRI] } });
    // When: Monday is removed
    // Then: it is now due Wednesday, still coming back Friday
    expect(removeScheduledDay(todo, MON)).toEqual({ dueDate: WED, recurrence: { kind: "dates", dates: [WED, FRI] } });
  });

  it("turns back into a plain todo when only one day is left, and undated when none is", () => {
    // Given: a two-day todo and a one-off due Monday
    const twoDays = testTodo({ dueDate: MON, recurrence: { kind: "dates", dates: [MON, FRI] } });
    // When / Then: removing a day leaves a plain due date, removing the last clears it
    expect(removeScheduledDay(twoDays, FRI)).toEqual({ dueDate: MON, recurrence: null });
    expect(removeScheduledDay(testTodo({ dueDate: MON }), MON)).toEqual({ dueDate: null, recurrence: null });
  });

  it("never brings a series back onto a day that was already completed", () => {
    // Given: a Monday/Friday series whose Monday is done, so the open todo is due Friday
    const successor = testTodo({ dueDate: FRI, recurrence: { kind: "dates", dates: [MON, FRI] } });
    // When: Friday is taken off
    // Then: nothing is left to do (it does not fall back to the done Monday)
    expect(removeScheduledDay(successor, FRI)).toEqual({ dueDate: null, recurrence: null });
    // And: adding Wednesday keeps Friday, drops done Monday, and makes Wednesday next
    expect(addScheduledDay(successor, WED)).toEqual({ dueDate: WED, recurrence: { kind: "dates", dates: [WED, FRI] } });
  });

  it("lets a completed day be picked again", () => {
    // Given: a Monday/Friday series whose Monday is done, so it is open on Friday
    const successor = testTodo({ dueDate: FRI, recurrence: { kind: "dates", dates: [MON, FRI] } });
    // When / Then: Monday no longer counts as planned, and picking it again makes it next
    expect(isScheduledOn(successor, MON)).toBe(false);
    expect(addScheduledDay(successor, MON)).toEqual({ dueDate: MON, recurrence: { kind: "dates", dates: [MON, FRI] } });
  });

  it("counts only today's and later occurrences of a rule-based repeat", () => {
    // Given: a weekly Monday/Friday chore currently due Friday
    const chore = testTodo({ dueDate: FRI, recurrence: { kind: "weekly", weekdays: [1, 5] } });
    // When / Then: the open Friday and next Monday count; the earlier Monday does not
    expect(isScheduledOn(chore, FRI)).toBe(true);
    expect(isScheduledOn(chore, "2030-01-14")).toBe(true);
    expect(isScheduledOn(chore, MON)).toBe(false);
    expect(isScheduledOn(chore, WED)).toBe(false);
  });
});

describe("refusing a drag that would skip a planned day", () => {
  it("flags moving the open day past another day still to do", () => {
    // Given: a todo due Monday that also comes back Wednesday
    const todo = testTodo({ dueDate: MON, recurrence: { kind: "dates", dates: [MON, WED] } });
    // When / Then: dragging Monday to Friday passes Wednesday; to Tuesday does not
    expect(passesOpenDay(todo, FRI)).toBe(true);
    expect(passesOpenDay(todo, "2030-01-08")).toBe(false);
    expect(passesOpenDay(testTodo({ dueDate: MON }), FRI)).toBe(false);
  });
});

describe("dragging a specific-days todo to another day", () => {
  it("swaps only the dragged day and keeps the rest of the series", () => {
    // Given: a todo due Monday that also comes back on Friday
    const todo = testTodo({ dueDate: MON, recurrence: { kind: "dates", dates: [MON, FRI] } });
    // When: Monday's card is dragged onto Wednesday
    // Then: it is due Wednesday and still comes back on Friday
    expect(moveScheduledDay(todo, WED)).toEqual({ dueDate: WED, recurrence: { kind: "dates", dates: [WED, FRI] } });
  });

  it("turns back into a one-off when dragged onto its only other day", () => {
    // Given: a todo on Monday and Friday
    const todo = testTodo({ dueDate: MON, recurrence: { kind: "dates", dates: [MON, FRI] } });
    // When: Monday's card is dragged onto Friday
    // Then: it is a plain todo due Friday (no duplicate day)
    expect(moveScheduledDay(todo, FRI)).toEqual({ dueDate: FRI, recurrence: null });
  });

  it("leaves other todos to a plain due-date move", () => {
    // Given / When / Then: a one-off and a weekly todo need no series edit
    expect(moveScheduledDay(testTodo({ dueDate: MON }), WED)).toBeNull();
    expect(moveScheduledDay(testTodo({ dueDate: MON, recurrence: { kind: "weekly", weekdays: [1] } }), WED)).toBeNull();
  });
});

describe("deleting only this occurrence of a repeating todo", () => {
  it("moves a picked-days todo on to its next day and forgets this one", () => {
    // Given: a todo picked for Monday and Friday, due Monday
    const todo = testTodo({ dueDate: MON, recurrence: { kind: "dates", dates: [MON, FRI] } });
    // When: only Monday's one is deleted
    // Then: the todo is due Friday and Monday is no longer picked
    expect(skipOccurrence(todo)).toEqual({ dueDate: FRI, weekOf: null, recurrence: { kind: "dates", dates: [FRI] } });
  });

  it("moves a rule-based chore to its next occurrence, keeping its week in step", () => {
    // Given: a daily chore due Sunday 13th, planned for that week
    const todo = testTodo({ dueDate: "2030-01-13", weekOf: MON, recurrence: { kind: "daily" } });
    // When / Then: it moves to Monday 14th, in the next week
    expect(skipOccurrence(todo)).toEqual({ dueDate: "2030-01-14", weekOf: "2030-01-14" });
  });

  it("asks for a real delete when there is no next occurrence", () => {
    // Given: a picked-days todo on its last day, and a one-off
    const last = testTodo({ dueDate: FRI, recurrence: { kind: "dates", dates: [MON, FRI] } });
    // When / Then: there is nothing to move on to
    expect(skipOccurrence(last)).toBeNull();
    expect(skipOccurrence(testTodo({ dueDate: MON }))).toBeNull();
  });
});
