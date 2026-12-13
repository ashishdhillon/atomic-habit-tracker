import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StoreContextProvider } from "@/components/StoreProvider";
import { testStoreContext, testTodo } from "@/lib/test/fixtures";
import type { StoreState, Todo } from "@/lib/types";

import { TodoWeek } from "../week/TodoWeek";

/**
 * Component tests for the Week tab: a "This week" lane plus Monday-Sunday
 * columns. Moving a todo onto a day sets its due date; moving it onto the lane
 * clears the date and keeps it in this week. Moves are driven through the
 * "Move to..." menu because jsdom cannot lay out drag-and-drop (see the
 * TodoBoard tests and `drop-target.test.ts`).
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

  it("shows a This week lane and seven day columns from Monday to Sunday", () => {
    // Given / When: the week renders with no todos
    renderWeek([]);

    // Then: the lane comes first, then Mon..Sun with their dates
    const names = within(screen.getByRole("group", { name: "Todo week" }))
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent);
    expect(names).toEqual([
      "This week no day yet",
      "Mon Jan 7",
      "Tue Jan 8",
      "Wed Jan 9",
      "Thu Jan 10",
      "Fri Jan 11",
      "Sat Jan 12",
      "Sun Jan 13",
    ]);
  });

  it("places dated todos on their day, week-only todos in the lane, and hides other weeks", () => {
    // Given: todos for Monday, Wednesday, this week without a day, and next week
    renderWeek([
      testTodo({ id: "m", title: "Monday task", dueDate: MONDAY }),
      testTodo({ id: "w", title: "Wednesday task", dueDate: TODAY }),
      testTodo({ id: "l", title: "Some time", weekOf: MONDAY }),
      testTodo({ id: "n", title: "Next week", dueDate: "2030-01-15" }),
    ]);

    // Then: each sits in the right column and next week's is not shown
    expect(cardTitles("Mon")).toEqual(["Monday task"]);
    expect(cardTitles("Wed")).toEqual(["Wednesday task"]);
    expect(cardTitles("This week")).toEqual(["Some time"]);
    expect(screen.queryByText("Next week")).toBeNull();
  });

  it("sets the due date when a todo is moved onto a day", () => {
    // Given: a todo in the lane and one already on Friday at position 3
    const moveTodo = vi.fn(async () => true);
    renderWeek(
      [testTodo({ id: "l", title: "Some time", weekOf: MONDAY }), testTodo({ id: "f", title: "Friday", dueDate: "2030-01-11", position: 3 })],
      { moveTodo },
    );

    // When: the lane todo is moved to Friday
    moveVia("Some time", "Fri Jan 11");

    // Then: it gets Friday's date and goes below the existing card
    expect(moveTodo).toHaveBeenCalledWith("l", { dueDate: "2030-01-11", position: 4 });
  });

  it("clears the due date and keeps the week when a todo is moved onto the lane", () => {
    // Given: a todo due on Tuesday
    const moveTodo = vi.fn(async () => true);
    renderWeek([testTodo({ id: "t", title: "Tuesday task", dueDate: "2030-01-08" })], { moveTodo });

    // When: it is moved to This week
    moveVia("Tuesday task", "This week");

    // Then: the date is cleared and it is allocated to this Monday's week
    expect(moveTodo).toHaveBeenCalledWith("t", { dueDate: null, weekOf: MONDAY, position: 0 });
  });

  it("highlights today's column", () => {
    // Given / When: the week renders
    renderWeek([]);

    // Then: only Wednesday is marked as today for sighted and screen-reader users
    expect(column("Wed").getAttribute("aria-current")).toBe("date");
    expect(column("Tue").getAttribute("aria-current")).toBeNull();
  });
});
