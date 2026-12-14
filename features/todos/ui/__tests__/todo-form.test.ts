import { describe, expect, it } from "vitest";

import { testTodo } from "@/lib/test/fixtures";

import { formToDraft, todoToForm } from "../editor/todo-form";

// 2030-01-07 is a Monday, and "today": its occurrence was just completed.
const MON = "2030-01-07";
const WED = "2030-01-09";
const FRI = "2030-01-11";
const TODAY = MON;

describe("saving a specific-days todo from the editor", () => {
  it("keeps the open day when only the title changes", () => {
    // Given: a Monday/Friday series whose Monday is done, so it is open on Friday
    const todo = testTodo({ dueDate: FRI, recurrence: { kind: "dates", dates: [MON, FRI] } });
    // When: just the title is edited and saved
    const draft = formToDraft({ ...todoToForm(todo), title: "Renamed" }, TODAY, todo);
    // Then: it stays due Friday instead of jumping back to the done Monday
    expect(draft.dueDate).toBe(FRI);
    expect(draft.recurrence).toEqual({ kind: "dates", dates: [MON, FRI] });
  });

  it("makes a newly picked earlier day the next due day", () => {
    // Given: the same series, open on Friday
    const todo = testTodo({ dueDate: FRI, recurrence: { kind: "dates", dates: [MON, FRI] } });
    // When: Wednesday is picked as well
    const draft = formToDraft({ ...todoToForm(todo), dates: [MON, WED, FRI] }, TODAY, todo);
    // Then: Wednesday is next
    expect(draft.dueDate).toBe(WED);
  });

  it("leaves the todo undated when only completed days are left", () => {
    // Given: a Mon/Wed/Fri series whose Monday and Wednesday are done, open on Friday
    const todo = testTodo({ dueDate: FRI, recurrence: { kind: "dates", dates: [MON, WED, FRI] } });
    // When: Friday is unpicked
    const draft = formToDraft({ ...todoToForm(todo), dates: [MON, WED] }, TODAY, todo);
    // Then: it does not fall back onto a done day
    expect(draft).toMatchObject({ dueDate: null, recurrence: null });
  });

  it("keeps a completed card's date and days when only the title changes", () => {
    // Given: a done Mon/Wed card that was moved to Friday on the Week view
    const done = testTodo({ status: "done", completedOn: MON, dueDate: FRI, recurrence: { kind: "dates", dates: [MON, WED] } });
    // When: just the title is edited and saved
    const draft = formToDraft({ ...todoToForm(done), title: "Renamed" }, TODAY, done);
    // Then: it stays on Friday with its days, so it doesn't vanish from the Week
    expect(draft).toMatchObject({ dueDate: FRI, recurrence: { kind: "dates", dates: [MON, WED] } });
  });
});
