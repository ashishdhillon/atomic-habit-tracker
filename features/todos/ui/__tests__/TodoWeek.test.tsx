import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StoreContextProvider } from "@/components/StoreProvider";
import { testStoreContext, testTodo } from "@/lib/test/fixtures";
import type { StoreState, Todo } from "@/lib/types";

import { TodoWeek } from "../week/TodoWeek";

/**
 * Component tests for the Week tab: Monday-Sunday columns with an Unscheduled
 * row underneath. Moving a todo onto a day sets its due date; moving it onto
 * Unscheduled clears the date. "Add todo" on a day opens a picker to put
 * existing todos on that day (several days per todo) or type a new one.
 * Moves are driven through the "Move to..." menu because jsdom cannot lay out
 * drag-and-drop (see the TodoBoard tests and `drop-target.test.ts`).
 */

// Wednesday 9 January 2030; the week runs Monday 7 to Sunday 13.
const TODAY = "2030-01-09";
const MONDAY = "2030-01-07";

function renderWeek(todos: Todo[], store: Partial<StoreState> = {}) {
  const context = testStoreContext({ todos, ...store });
  render(
    <StoreContextProvider value={context}>
      <TodoWeek todos={todos} today={TODAY} habits={[]} onEdit={vi.fn()} />
    </StoreContextProvider>,
  );
  return context;
}

const column = (name: string) => screen.getByRole("region", { name: new RegExp(`^${name}`) });
const cardTitles = (name: string) =>
  within(column(name))
    .queryAllByRole("listitem")
    .map((card) => card.querySelector("span")?.textContent);

function moveVia(title: string, target: string) {
  fireEvent.click(screen.getByRole("button", { name: `Move "${title}" to…` }));
  fireEvent.click(screen.getByRole("menuitem", { name: target }));
}

describe("TodoWeek", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows seven day columns from Monday to Sunday and an Unscheduled row below", () => {
    // Given / When: the week renders with no todos
    renderWeek([]);

    // Then: Mon..Sun with their dates, then the Unscheduled row last
    const names = within(screen.getByRole("group", { name: "Todo week" }))
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent);
    expect(names).toEqual([
      "Mon Jan 7",
      "Tue Jan 8",
      "Wed Jan 9",
      "Thu Jan 10",
      "Fri Jan 11",
      "Sat Jan 12",
      "Sun Jan 13",
      "Unscheduled drag onto a day",
    ]);
  });

  it("places dated todos on their day, every undated todo in Unscheduled, and hides other weeks", () => {
    // Given: todos for Monday, Wednesday, two without a date (one planned for this week), and next week
    renderWeek([
      testTodo({ id: "m", title: "Monday task", dueDate: MONDAY }),
      testTodo({ id: "w", title: "Wednesday task", dueDate: TODAY }),
      testTodo({ id: "l", title: "Some time", weekOf: MONDAY, position: 1 }),
      testTodo({ id: "u", title: "No plan", position: 2 }),
      testTodo({ id: "n", title: "Next week", dueDate: "2030-01-15" }),
    ]);

    // Then: each sits in the right column, both undated todos can be dragged from Unscheduled
    expect(cardTitles("Mon")).toEqual(["Monday task"]);
    expect(cardTitles("Wed")).toEqual(["Wednesday task"]);
    expect(cardTitles("Unscheduled")).toEqual(["Some time", "No plan"]);
    expect(screen.queryByText("Next week")).toBeNull();
  });

  it("sets the due date when a todo is moved onto a day", () => {
    // Given: an undated todo and one already on Friday at position 3
    const placeTodo = vi.fn(async () => true);
    renderWeek(
      [testTodo({ id: "l", title: "Some time" }), testTodo({ id: "f", title: "Friday", dueDate: "2030-01-11", position: 3 })],
      { placeTodo },
    );

    // When: the undated todo is moved to Friday
    moveVia("Some time", "Fri Jan 11");

    // Then: it gets Friday's date and goes below the existing card
    expect(placeTodo).toHaveBeenCalledWith("l", { dueDate: "2030-01-11" }, ["f", "l"]);
  });

  it("clears the due date when a todo is moved onto Unscheduled", () => {
    // Given: a todo due on Tuesday
    const placeTodo = vi.fn(async () => true);
    renderWeek([testTodo({ id: "t", title: "Tuesday task", dueDate: "2030-01-08" })], { placeTodo });

    // When: it is moved to Unscheduled
    moveVia("Tuesday task", "Unscheduled");

    // Then: the date is cleared
    expect(placeTodo).toHaveBeenCalledWith("t", { dueDate: null }, ["t"]);
  });

  it("moves only the dragged day of a todo picked for several days", async () => {
    // Given: a todo due Monday that also comes back on Friday
    const placeTodo = vi.fn(async () => true);
    const updateTodo = vi.fn(async () => true);
    renderWeek([testTodo({ id: "s", title: "Stretch", dueDate: MONDAY, recurrence: { kind: "dates", dates: [MONDAY, "2030-01-11"] } })], {
      placeTodo,
      updateTodo,
    });

    // When: Monday's card is moved to Wednesday
    moveVia("Stretch", "Wed Jan 9");

    // Then: Monday is swapped for Wednesday and Friday is kept, and the card is
    // placed straight away (queued behind the edit) rather than after it saves
    expect(updateTodo).toHaveBeenCalledWith("s", { dueDate: TODAY, recurrence: { kind: "dates", dates: [TODAY, "2030-01-11"] } });
    expect(placeTodo).toHaveBeenCalledWith("s", null, ["s"], expect.any(Promise));
  });

  it("moves a completed specific-days card by its date alone", () => {
    // Given: a done Monday card from a Monday/Wednesday series
    const placeTodo = vi.fn(async () => true);
    const updateTodo = vi.fn(async () => true);
    const done = testTodo({
      id: "d",
      title: "Done stretch",
      status: "done",
      completedOn: MONDAY,
      dueDate: MONDAY,
      recurrence: { kind: "dates", dates: [MONDAY, TODAY] },
    });
    renderWeek([done], { placeTodo, updateTodo });

    // When: it is moved to Friday, past Wednesday
    moveVia("Done stretch", "Fri Jan 11");

    // Then: it is not refused and its series is left alone
    expect(updateTodo).not.toHaveBeenCalled();
    expect(placeTodo).toHaveBeenCalledWith("d", { dueDate: "2030-01-11" }, expect.any(Array));
  });

  it("refuses to drag a picked day past another day still to do", () => {
    // Given: a todo due Monday that also comes back on Wednesday
    const placeTodo = vi.fn(async () => true);
    const updateTodo = vi.fn(async () => true);
    const showToast = vi.fn();
    renderWeek([testTodo({ id: "s", title: "Stretch", dueDate: MONDAY, recurrence: { kind: "dates", dates: [MONDAY, TODAY] } })], {
      placeTodo,
      updateTodo,
      showToast,
    });

    // When: Monday's card is moved to Friday, beyond Wednesday
    moveVia("Stretch", "Fri Jan 11");

    // Then: nothing is saved and the user is told why
    expect(updateTodo).not.toHaveBeenCalled();
    expect(placeTodo).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith("Can't move past another planned day", expect.any(String));
  });

  it("shows where a repeating todo comes back later in the week, without a copy", () => {
    // Given: a todo due Monday that repeats every Monday, Wednesday and Friday
    renderWeek([testTodo({ id: "r", title: "Gym", dueDate: MONDAY, recurrence: { kind: "weekly", weekdays: [1, 3, 5] } })]);

    // Then: Monday has the real card; Wednesday and Friday show "repeats" previews
    expect(within(column("Mon")).getByRole("button", { name: `Move "Gym" to…` })).toBeTruthy();
    expect(within(column("Wed")).getByRole("list", { name: "Repeats on Wed Jan 9" })).toBeTruthy();
    expect(within(column("Fri")).getByRole("button", { name: "Gym" })).toBeTruthy();
    expect(within(column("Tue")).queryByText("Gym")).toBeNull();
  });

  it("opens a day picker that puts existing todos on that day", () => {
    // Given: an undated todo, one due Monday, and a weekly chore
    const updateTodo = vi.fn(async () => true);
    renderWeek(
      [
        testTodo({ id: "u", title: "Read" }),
        testTodo({ id: "m", title: "Call mum", dueDate: MONDAY }),
        testTodo({ id: "w", title: "Bins", dueDate: MONDAY, recurrence: { kind: "weekly", weekdays: [1] } }),
      ],
      { updateTodo },
    );

    // When: Wednesday's "Add todo" is opened and two todos are ticked
    fireEvent.click(screen.getByRole("button", { name: "Add a todo to Wed Jan 9" }));
    const dialog = screen.getByRole("dialog", { name: "Plan Wed Jan 9" });
    fireEvent.click(within(dialog).getByRole("button", { name: /^Read/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: /^Call mum/ }));

    // Then: the undated todo is due Wednesday, the Monday one now also comes back Wednesday,
    // and the rule-based chore can't be picked here
    expect(updateTodo).toHaveBeenCalledWith("u", { dueDate: TODAY, recurrence: null });
    expect(updateTodo).toHaveBeenCalledWith("m", { dueDate: MONDAY, recurrence: { kind: "dates", dates: [MONDAY, TODAY] } });
    expect((within(dialog).getByRole("button", { name: /^Bins/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("locks a todo in the day picker while it is still being created", () => {
    // Given: a todo just typed in, still waiting for the server to give it a real id
    const updateTodo = vi.fn(async () => true);
    renderWeek([testTodo({ id: "temp-1", title: "Draft" })], { updateTodo });

    // When: the day picker is opened and the pending todo is clicked
    fireEvent.click(screen.getByRole("button", { name: "Add a todo to Wed Jan 9" }));
    const option = within(screen.getByRole("dialog", { name: "Plan Wed Jan 9" })).getByRole("button", { name: /^Draft/ });
    fireEvent.click(option);

    // Then: it can't be picked yet, so no update is sent for the temporary id
    expect((option as HTMLButtonElement).disabled).toBe(true);
    expect(updateTodo).not.toHaveBeenCalled();
  });

  it("adds a brand-new todo straight onto the picked day", async () => {
    // Given: the day picker for Friday
    const createTodo = vi.fn(async () => true);
    renderWeek([], { createTodo });
    fireEvent.click(screen.getByRole("button", { name: "Add a todo to Fri Jan 11" }));

    // When: a title is typed and submitted
    fireEvent.change(screen.getByRole("textbox", { name: "New todo for Fri Jan 11" }), { target: { value: "Buy milk" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    // Then: the todo is created due on Friday
    await vi.waitFor(() => expect(createTodo).toHaveBeenCalledWith({ title: "Buy milk", dueDate: "2030-01-11" }));
  });

  it("highlights today's column", () => {
    // Given / When: the week renders
    renderWeek([]);

    // Then: only Wednesday is marked as today for sighted and screen-reader users
    expect(column("Wed").getAttribute("aria-current")).toBe("date");
    expect(column("Tue").getAttribute("aria-current")).toBeNull();
  });

  it("shows a visible Today badge on today's column even when it is empty", () => {
    // Given / When: the week renders with no todos at all
    renderWeek([]);

    // Then: only Wednesday carries the text cue, and the heading stays the date
    expect(within(column("Wed")).getByText("Today")).toBeTruthy();
    expect(within(column("Tue")).queryByText("Today")).toBeNull();
    expect(within(column("Wed")).getByRole("heading").textContent).toBe("Wed Jan 9");
  });

  it("shows no Today badge when today falls outside the rendered week", () => {
    // Given / When: today is a Sunday at the week boundary; the week is Mon 7 - Sun 13
    const context = testStoreContext({ todos: [] });
    render(
      <StoreContextProvider value={context}>
        <TodoWeek todos={[]} today="2030-01-13" habits={[]} onEdit={vi.fn()} />
      </StoreContextProvider>,
    );

    // Then: Sunday is today and Monday is not
    expect(column("Sun").getAttribute("aria-current")).toBe("date");
    expect(within(column("Sun")).getByText("Today")).toBeTruthy();
    expect(screen.getAllByText("Today")).toHaveLength(1);
  });
});