import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
  TodoWeek: ({ todos, today }: { todos: Todo[]; today: string }) => <p data-today={today}>Week view with {todos.length} todos</p>,
}));

/**
 * Component tests for the /todos page List view: todos are grouped into the
 * right sections, late todos are flagged, a todo is added from just its
 * title, and the row buttons (including deleting a repeating todo) call the store.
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

    // Then: the empty state invites them to type one into the quick-add box
    expect(screen.getByRole("heading", { name: "No todos yet" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "New todo title" })).toBeTruthy();
  });

  it("adds a todo from just a title and clears the box for the next one", async () => {
    // Given: the page with an empty quick-add box
    const createTodo = vi.fn(async () => true);
    renderView({ createTodo, todos: [] });
    const box = screen.getByRole("textbox", { name: "New todo title" }) as HTMLInputElement;
    expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);

    // When: a title is typed and Enter is pressed (the form submits)
    fireEvent.change(box, { target: { value: "  Book dentist  " } });
    fireEvent.submit(box.closest("form")!);

    // Then: only the trimmed title is sent, no editor opens, and the box is emptied
    await vi.waitFor(() => expect(box.value).toBe(""));
    expect(createTodo).toHaveBeenCalledWith({ title: "Book dentist", requestId: expect.any(String) });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the typed title when saving fails", async () => {
    // Given: a store that refuses the new todo
    const createTodo = vi.fn(async () => false);
    renderView({ createTodo, todos: [] });
    const box = screen.getByRole("textbox", { name: "New todo title" }) as HTMLInputElement;

    // When: a title is submitted
    fireEvent.change(box, { target: { value: "Book dentist" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    // Then: the title is put back so the user can try again
    await vi.waitFor(() => expect(box.value).toBe("Book dentist"));
    expect(createTodo).toHaveBeenCalled();
  });

  it("keeps a second title typed while the first is still saving", async () => {
    // Given: a slow store, and a first todo already sent
    let finish: (ok: boolean) => void = () => {};
    const createTodo = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    renderView({ createTodo, todos: [] });
    const box = screen.getByRole("textbox", { name: "New todo title" }) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "First" } });
    fireEvent.submit(box.closest("form")!);

    // When: the next title is typed before the first save finishes, then the save completes
    fireEvent.change(box, { target: { value: "Second" } });
    await act(async () => finish(true));

    // Then: the second title is still in the box, ready to add
    expect(box.value).toBe("Second");
  });

  it("lists a title that failed while another was being typed, with a retry", async () => {
    // Given: the first save will fail, the retry will succeed
    let finish: (ok: boolean) => void = () => {};
    const createTodo = vi
      .fn()
      .mockImplementationOnce(() => new Promise<boolean>((resolve) => (finish = resolve)))
      .mockResolvedValueOnce(true);
    renderView({ createTodo, todos: [] });
    const box = screen.getByRole("textbox", { name: "New todo title" }) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "First" } });
    fireEvent.submit(box.closest("form")!);

    // When: a second title is typed and then the first save fails
    fireEvent.change(box, { target: { value: "Second" } });
    await act(async () => finish(false));

    // Then: the typing is kept and the lost title is listed with a Retry
    expect(box.value).toBe("Second");
    const failed = screen.getByRole("list", { name: "Todos not saved" });
    expect(within(failed).getByText(/First/)).toBeTruthy();

    // When: Retry is pressed / Then: it is sent again and leaves the list
    await act(async () => fireEvent.click(within(failed).getByRole("button", { name: /Retry/ })));
    const [[first], [retried]] = createTodo.mock.calls as [{ title: string; requestId: string }][];
    expect(retried).toEqual({ title: "First", requestId: first.requestId });
    expect(screen.queryByRole("list", { name: "Todos not saved" })).toBeNull();
  });

  it("resends a title put back in the box under the same request id, and a new title under a new one", async () => {
    // Given: the first save reports failure (though it may have landed)
    const createTodo = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    renderView({ createTodo, todos: [] });
    const box = screen.getByRole("textbox", { name: "New todo title" }) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "Book dentist" } });
    fireEvent.submit(box.closest("form")!);
    await vi.waitFor(() => expect(box.value).toBe("Book dentist"));

    // When: the unchanged title is sent again, then a different one
    await act(async () => fireEvent.submit(box.closest("form")!));
    fireEvent.change(box, { target: { value: "Call mum" } });
    await act(async () => fireEvent.submit(box.closest("form")!));

    // Then: the resend reuses the id (the server returns the first todo); the new title does not
    const ids = (createTodo.mock.calls as [{ requestId: string }][]).map(([draft]) => draft.requestId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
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

  it("asks whether to delete only this one or all future ones for a repeating todo", async () => {
    // Given: a weekly todo due Wednesday
    const deleteTodo = vi.fn(async () => true);
    const updateTodo = vi.fn(async () => true);
    const confirm = vi.spyOn(window, "confirm");
    renderView({
      deleteTodo,
      updateTodo,
      todos: [testTodo({ id: "r", title: "Bins", dueDate: "2030-01-09", recurrence: { kind: "weekly", weekdays: [3] } })],
    });

    // When: Delete is pressed, then "Only this one"
    fireEvent.click(screen.getByRole("button", { name: 'Delete "Bins"' }));
    const dialog = screen.getByRole("dialog", { name: /Delete .Bins/ });
    fireEvent.click(within(dialog).getByRole("button", { name: "Only this one" }));

    // Then: the series is kept and simply moves on to next Wednesday; no browser confirm is used
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(updateTodo).toHaveBeenCalledWith("r", { dueDate: "2030-01-16", weekOf: null });
    expect(deleteTodo).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();

    // When: Delete is pressed again, then "This and all future"
    fireEvent.click(screen.getByRole("button", { name: 'Delete "Bins"' }));
    fireEvent.click(screen.getByRole("button", { name: "This and all future" }));

    // Then: the todo is deleted
    await vi.waitFor(() => expect(deleteTodo).toHaveBeenCalledWith("r"));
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

  it("opens the editor for an existing todo", () => {
    // Given: one todo
    renderView({ todos: [testTodo({ id: "a", title: "Stretch" })] });

    // When / Then: Edit opens it filled in
    fireEvent.click(screen.getByRole("button", { name: 'Edit "Stretch"' }));
    expect(screen.getByRole("dialog", { name: "Edit todo" })).toBeTruthy();
  });

  it("closes the editor at once on save while the server is slow, then keeps it closed on success", async () => {
    // Given: a save that has not answered yet
    let answer!: (ok: boolean) => void;
    const updateTodo = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
    renderView({ updateTodo, todos: [testTodo({ id: "a", title: "Stretch" })] });

    // When: the user renames it and saves
    fireEvent.click(screen.getByRole("button", { name: 'Edit "Stretch"' }));
    fireEvent.change(screen.getByRole("textbox", { name: /^title/i }), { target: { value: "Stretch well" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    // Then: the dialog is gone before the server answers, and stays gone after it succeeds
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(updateTodo).toHaveBeenCalledWith("a", expect.objectContaining({ title: "Stretch well" }));
    await act(async () => answer(true));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reopens a failed edit with the user's changes so it can be retried once", async () => {
    // Given: the first save fails, the retry succeeds
    const updateTodo = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    renderView({ updateTodo, todos: [testTodo({ id: "a", title: "Stretch" })] });

    // When: the user saves a rename and it fails
    fireEvent.click(screen.getByRole("button", { name: 'Edit "Stretch"' }));
    fireEvent.change(screen.getByRole("textbox", { name: /^title/i }), { target: { value: "Stretch well" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /save/i })));

    // Then: the editor is back with the typed title; saving again sends one more write and closes
    expect(screen.getByRole("dialog", { name: "Edit todo" })).toBeTruthy();
    expect((screen.getByRole("textbox", { name: /^title/i }) as HTMLInputElement).value).toBe("Stretch well");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /save/i })));
    expect(updateTodo).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).toBeNull();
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

  it("disables quick add at 50 open todos and says why", () => {
    // Given / When: 50 open todos
    const todos = Array.from({ length: 50 }, (_, index) => testTodo({ id: `t${index}`, title: `Task ${index}` }));
    renderView({ todos });

    // Then: adding is blocked with an explanation
    expect((screen.getByRole("textbox", { name: "New todo title" }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);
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

  describe("at local midnight", () => {
    beforeEach(() => {
      // Wednesday 9 January 2030, 30 seconds before local midnight.
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2030, 0, 9, 23, 59, 30));
    });

    async function openWeek() {
      renderView({ todos: [testTodo({ id: "a", title: "Stretch" })] });
      fireEvent.click(screen.getByRole("tab", { name: "Week" }));
      return screen.findByText(/Week view/);
    }

    it("moves today to the next day once local midnight passes", async () => {
      // Given: the Week tab is open on Wednesday evening
      const week = await openWeek();
      expect(week.getAttribute("data-today")).toBe("2030-01-09");

      // When: the clock passes midnight
      await act(async () => {
        await vi.advanceTimersByTimeAsync(32_000);
      });

      // Then: Thursday is today
      expect(screen.getByText(/Week view/).getAttribute("data-today")).toBe("2030-01-10");
    });

    it("keeps today until midnight actually arrives", async () => {
      // Given: the Week tab is open on Wednesday evening
      await openWeek();

      // When: time moves on but stays before midnight
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000);
      });

      // Then: Wednesday is still today
      expect(screen.getByText(/Week view/).getAttribute("data-today")).toBe("2030-01-09");
    });
  });
});

/**
 * Layout grouping: the quick-add form, its error/Retry rows and the cap note
 * share one group that comes before (never inside) the empty card or tabs, so
 * the page spacing sits between them and the form controls stay associated.
 */
describe("TodosView quick-add grouping", () => {
  afterEach(() => cleanup());

  /** The group holding the quick-add form. */
  function composeGroup() {
    const form = screen.getByRole("textbox", { name: "New todo title" }).closest("form")!;
    return form.parentElement as HTMLElement;
  }

  it("puts the quick-add group before the empty-state card", () => {
    // Given / When: no todos
    renderView({ todos: [] });

    // Then: the card follows the group and is not inside it
    const group = composeGroup();
    const card = screen.getByRole("heading", { name: "No todos yet" });
    expect(group.contains(card)).toBe(false);
    expect(group.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("puts the quick-add group before the tabs when todos exist", () => {
    // Given / When: one todo
    renderView({ todos: [testTodo({ title: "Stretch" })] });

    // Then: the tab list follows the group
    const group = composeGroup();
    const tabs = screen.getByRole("tablist", { name: "Todo views" });
    expect(group.contains(tabs)).toBe(false);
    expect(group.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the cap note in the group, after the form and before the tabs", () => {
    // Given / When: the open-todo cap is reached
    const todos = Array.from({ length: 50 }, (_, index) => testTodo({ id: `t${index}`, title: `Task ${index}` }));
    renderView({ todos });

    // Then: the note sits with the form, above the results
    const group = composeGroup();
    const note = screen.getByRole("status");
    expect(group.contains(note)).toBe(true);
    expect(note.closest("form")).toBeNull();
    expect(note.compareDocumentPosition(screen.getByRole("tablist")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows no cap note while adding is allowed", () => {
    // Given / When: under the cap
    renderView({ todos: [] });

    // Then: no cap note is rendered
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps a long too-long-title error inside the form, linked to the field", () => {
    // Given: the page with an empty box
    renderView({ todos: [] });
    const box = screen.getByRole("textbox", { name: "New todo title" }) as HTMLInputElement;

    // When: a title far over the limit is typed
    fireEvent.change(box, { target: { value: "x".repeat(400) } });

    // Then: the error shows in the form, the field is flagged and still focusable
    const alert = screen.getByRole("alert");
    expect(alert.closest("form")).toBe(box.closest("form"));
    expect(box.getAttribute("aria-invalid")).toBe("true");
    box.focus();
    expect(document.activeElement).toBe(box);
  });

  it("keeps long failed titles and Retry inside the form, above the card", async () => {
    // Given: a slow first save that will fail
    let finish: (ok: boolean) => void = () => {};
    const createTodo = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    renderView({ createTodo, todos: [] });
    const box = screen.getByRole("textbox", { name: "New todo title" }) as HTMLInputElement;
    const longTitle = "A very long todo title ".repeat(4).trim();
    fireEvent.change(box, { target: { value: longTitle } });
    fireEvent.submit(box.closest("form")!);

    // When: the next title is typed and the first save fails
    fireEvent.change(box, { target: { value: "Next" } });
    await act(async () => finish(false));

    // Then: the Retry row is in the form and the card still follows the group
    const failed = screen.getByRole("list", { name: "Todos not saved" });
    expect(failed.closest("form")).toBe(box.closest("form"));
    expect(within(failed).getByText(new RegExp(longTitle))).toBeTruthy();
    const card = screen.getByRole("heading", { name: "No todos yet" });
    expect(composeGroup().compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
