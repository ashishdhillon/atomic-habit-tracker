import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreContextProvider } from "@/components/StoreProvider";
import { testHabit, testStoreContext, testTodo } from "@/lib/test/fixtures";
import type { StoreState, Todo } from "@/lib/types";

import { TodosView } from "../todos/TodosView";

// The Board and Week tabs are loaded on demand; stand-ins keep this test about
// the page itself (the real views have their own tests).
vi.mock("../board/TodoBoard", () => ({
  TodoBoard: ({ todos }: { todos: Todo[] }) => <p>Board view with {todos.length} todos</p>,
}));
vi.mock("../week/TodoWeek", () => ({
  TodoWeek: ({ todos }: { todos: Todo[] }) => <p>Week view with {todos.length} todos</p>,
}));

/**
 * Component tests for the /todos page List view: todos are grouped into the
 * right sections, late todos are flagged, the empty state invites a first
 * todo, and the row buttons call the store.
 */

// Wednesday 9 January 2030, midday local time.
const TODAY = new Date(2030, 0, 9, 12);

function renderView(store: Partial<StoreState> = {}) {
  const context = testStoreContext({
    habits: [testHabit({ id: "habit_run", name: "Morning run", identity: "runner" })],
    ...store,
  });
  render(
    <StoreContextProvider value={context}>
      <TodosView />
    </StoreContextProvider>,
  );
  return context;
}

/** The titles listed in the section labelled `name`, in order. */
function titlesIn(name: string) {
  const section = screen.getByRole("region", { name: new RegExp(`^${name}`) });
  return within(section)
    .getAllByRole("listitem")
    .map((item) => item.querySelector("span")?.textContent);
}

describe("TodosView list", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(TODAY);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("shows an empty state with a way to add the first todo", () => {
    // Given / When: the user has no todos
    renderView({ todos: [] });

    // Then: the empty state invites them to add one
    expect(screen.getByRole("heading", { name: "No todos yet" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "New todo" }).length).toBeGreaterThan(0);
  });

  it("groups todos into favourites, overdue, today, upcoming, no date and a collapsed done section", () => {
    // Given: one todo for each section
    const todos: Todo[] = [
      testTodo({ id: "fav", title: "Favourite task", favorite: true, dueDate: "2030-01-01" }),
      testTodo({ id: "late", title: "Late task", dueDate: "2030-01-08" }),
      testTodo({ id: "now", title: "Today task", dueDate: "2030-01-09" }),
      testTodo({ id: "soon", title: "Soon task", dueDate: "2030-01-12" }),
      testTodo({ id: "free", title: "Undated task" }),
      testTodo({ id: "fin", title: "Finished task", status: "done", completedOn: "2030-01-08" }),
    ];

    // When: the page renders
    renderView({ todos });

    // Then: each todo sits in its section, and Done is folded away last
    expect(titlesIn("Favourites")).toEqual(["Favourite task"]);
    expect(titlesIn("Overdue")).toEqual(["Late task"]);
    expect(titlesIn("Today")).toEqual(["Today task"]);
    expect(titlesIn("Upcoming")).toEqual(["Soon task"]);
    expect(titlesIn("No date")).toEqual(["Undated task"]);
    const done = screen.getByText("Done", { selector: "summary" }).closest("details");
    expect(done?.open).toBe(false);
    expect(within(done as HTMLElement).getByText("Finished task")).toBeTruthy();
  });

  it("flags a late todo as overdue, even when it is a favourite", () => {
    // Given: a late favourite and an on-time todo
    renderView({
      todos: [
        testTodo({ id: "fav", title: "Late favourite", favorite: true, dueDate: "2030-01-02" }),
        testTodo({ id: "ok", title: "On time", dueDate: "2030-01-10" }),
      ],
    });

    // Then: only the late one carries the Overdue badge
    expect(screen.getAllByText("Overdue", { selector: "span" })).toHaveLength(1);
    const favourites = screen.getByRole("region", { name: /^Favourites/ });
    expect(within(favourites).getByText("Overdue")).toBeTruthy();
  });

  it("shows the due date, estimate, linked habit and identity on a row", () => {
    // Given: a fully linked todo due tomorrow
    renderView({
      todos: [
        testTodo({ title: "Lay out kit", dueDate: "2030-01-10", estimateMinutes: 90, habitIds: ["habit_run"], identities: ["runner"] }),
      ],
    });

    // Then: its facts are shown in plain words
    const row = screen.getByRole("listitem");
    expect(within(row).getByText("Tomorrow")).toBeTruthy();
    expect(within(row).getByText("1 h 30 min")).toBeTruthy();
    expect(within(row).getByText("Morning run")).toBeTruthy();
    expect(within(row).getByText("I am runner")).toBeTruthy();
  });

  it("ticks an open todo off and reopens a done one", () => {
    // Given: one open and one done todo
    const completeTodo = vi.fn(async () => true);
    const reopenTodo = vi.fn(async () => true);
    renderView({
      completeTodo,
      reopenTodo,
      todos: [testTodo({ id: "open", title: "Open one" }), testTodo({ id: "fin", title: "Done one", status: "done" })],
    });

    // When: each tick box is clicked
    fireEvent.click(screen.getByRole("checkbox", { name: 'Mark "Open one" as done' }));
    fireEvent.click(screen.getByRole("checkbox", { name: 'Mark "Done one" as not done' }));

    // Then: the store completes the open one and reopens the done one
    expect(completeTodo).toHaveBeenCalledWith("open");
    expect(reopenTodo).toHaveBeenCalledWith("fin");
  });

  it("ticks a todo off when the tap lands on the area around the small tick box", () => {
    // Given: one open todo
    const completeTodo = vi.fn(async () => true);
    renderView({ completeTodo, todos: [testTodo({ id: "open", title: "Open one" })] });

    // When: the 44px area around the box (its label wrapper) is tapped, not the box itself
    const box = screen.getByRole("checkbox", { name: 'Mark "Open one" as done' });
    const hitArea = box.closest("label");
    expect(hitArea).not.toBeNull();
    fireEvent.click(hitArea!);

    // Then: the todo is completed
    expect(completeTodo).toHaveBeenCalledWith("open");
  });

  it("toggles a favourite with a pressed-state button", () => {
    // Given: a non-favourite todo
    const updateTodo = vi.fn(async () => true);
    renderView({ updateTodo, todos: [testTodo({ id: "a", title: "Stretch" })] });

    // When: the star is pressed
    const star = screen.getByRole("button", { name: 'Favourite "Stretch"' });
    expect(star.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(star);

    // Then: the store marks it a favourite
    expect(updateTodo).toHaveBeenCalledWith("a", { favorite: true });
  });

  it("deletes only after the user confirms", () => {
    // Given: a todo and a user who first cancels, then confirms
    const deleteTodo = vi.fn(async () => true);
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderView({ deleteTodo, todos: [testTodo({ id: "a", title: "Stretch" })] });
    const button = screen.getByRole("button", { name: 'Delete "Stretch"' });

    // When / Then: cancelling keeps it; confirming deletes it
    fireEvent.click(button);
    expect(deleteTodo).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(deleteTodo).toHaveBeenCalledWith("a");
  });

  it("disables the buttons of a todo that is still being saved", () => {
    // Given: a todo with a temporary id
    renderView({ todos: [testTodo({ id: "temp-1", title: "Saving" })] });

    // Then: it cannot be ticked, edited or deleted yet
    expect((screen.getByRole("checkbox", { name: /Saving/ }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: 'Delete "Saving"' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("opens the editor for a new todo and for an existing one", () => {
    // Given: one todo
    renderView({ todos: [testTodo({ id: "a", title: "Stretch" })] });

    // When / Then: New todo opens an empty editor
    fireEvent.click(screen.getByRole("button", { name: "New todo" }));
    expect(screen.getByRole("dialog", { name: "New todo" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    // When / Then: Edit opens it filled in
    fireEvent.click(screen.getByRole("button", { name: 'Edit "Stretch"' }));
    expect(screen.getByRole("dialog", { name: "Edit todo" })).toBeTruthy();
  });

  it("offers Turn into habit only on open recurring todos", () => {
    // Given: an open weekly todo, a one-off todo and a finished weekly todo
    renderView({
      todos: [
        testTodo({ id: "rec", title: "Water plants", recurrence: { kind: "weekly", weekdays: [6] } }),
        testTodo({ id: "one", title: "Book dentist" }),
        testTodo({ id: "old", title: "Old chore", status: "done", completedOn: "2030-01-08", recurrence: { kind: "daily" } }),
      ],
    });

    // Then: only the open recurring todo links to the pre-filled habit wizard
    const link = screen.getByRole("link", { name: 'Turn "Water plants" into a habit' });
    expect(link.getAttribute("href")).toBe("/habits/new?fromTodo=rec");
    expect(screen.queryByRole("link", { name: 'Turn "Book dentist" into a habit' })).toBeNull();
    expect(screen.queryByRole("link", { name: 'Turn "Old chore" into a habit' })).toBeNull();
  });

  it("disables New todo at 50 open todos and says why", () => {    // Given / When: 50 open todos
    const todos = Array.from({ length: 50 }, (_, index) => testTodo({ id: `t${index}`, title: `Task ${index}` }));
    renderView({ todos });

    // Then: adding is blocked with an explanation
    expect((screen.getByRole("button", { name: "New todo" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toMatch(/50 open todos/);
  });
});

describe("TodosView tabs", () => {
  afterEach(() => cleanup());

  it("starts on the List tab and switches to the Board and Week views", async () => {
    // Given: two todos on the page
    renderView({ todos: [testTodo({ id: "a", title: "Stretch" }), testTodo({ id: "b", title: "Plan" })] });
    const tabs = within(screen.getByRole("tablist", { name: "Todo views" }));
    expect(tabs.getByRole("tab", { name: "List" }).getAttribute("aria-selected")).toBe("true");

    // When: the Board tab is chosen
    fireEvent.click(tabs.getByRole("tab", { name: "Board" }));

    // Then: the board loads with the same todos and the list is hidden
    expect(await screen.findByText("Board view with 2 todos")).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /Stretch/ })).toBeNull();

    // When: the Week tab is chosen
    fireEvent.click(tabs.getByRole("tab", { name: "Week" }));

    // Then: the week view loads
    expect(await screen.findByText("Week view with 2 todos")).toBeTruthy();
    expect(tabs.getByRole("tab", { name: "Week" }).getAttribute("aria-selected")).toBe("true");
  });
});
