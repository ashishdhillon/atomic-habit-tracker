import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StoreContextProvider } from "@/components/StoreProvider";
import { testHabit, testStoreContext, testTodo } from "@/lib/test/fixtures";
import type { StoreState, Todo } from "@/lib/types";

import { TodoEditor } from "../editor/TodoEditor";

/**
 * Component tests for the todo editor dialog: what it shows in create and
 * edit mode, the inline messages for every limit, the cap message, and what
 * it hands to the store when saved.
 */

function renderEditor(store: Partial<StoreState> = {}, todo?: Todo) {
  const onClose = vi.fn();
  const context = testStoreContext({
    habits: [testHabit({ id: "habit_run", name: "Morning run", identity: "runner" })],
    todos: [],
    ...store,
  });
  render(
    <StoreContextProvider value={context}>
      <TodoEditor todo={todo} onClose={onClose} />
    </StoreContextProvider>,
  );
  return { onClose, context };
}

const titleBox = () => screen.getByRole("textbox", { name: /title/i });
const saveButton = (name: RegExp = /add todo/i) => screen.getByRole("button", { name });
const type = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });

/** `count` open todos, the first `recurring` repeating daily. */
function openTodos(count: number, recurring = 0): Todo[] {
  return Array.from({ length: count }, (_, index) =>
    testTodo({ id: `todo_${index}`, recurrence: index < recurring ? { kind: "daily" } : null }),
  );
}

describe("TodoEditor", () => {
  afterEach(cleanup);

  describe("create vs edit", () => {
    it("opens empty in create mode with Add disabled until there is a title", () => {
      // Given / When: the editor opens without a todo
      renderEditor();

      // Then: it is a labelled dialog with an empty title and a disabled Add button
      expect(screen.getByRole("dialog", { name: "New todo" })).toBeTruthy();
      expect((titleBox() as HTMLInputElement).value).toBe("");
      expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    });

    it("opens pre-filled in edit mode and saves the changes with updateTodo", async () => {
      // Given: an existing weekly todo
      const todo = testTodo({
        id: "todo_a",
        title: "Water plants",
        dueDate: "2030-01-07",
        estimateMinutes: 15,
        recurrence: { kind: "weekly", weekdays: [1, 4] },
      });
      const updateTodo = vi.fn(async () => true);
      const { onClose } = renderEditor({ updateTodo, todos: [todo] }, todo);

      // When: the user renames it and saves
      expect(screen.getByRole("dialog", { name: "Edit todo" })).toBeTruthy();
      expect((titleBox() as HTMLInputElement).value).toBe("Water plants");
      expect((screen.getByRole("checkbox", { name: "Monday" }) as HTMLInputElement).checked).toBe(true);
      type(titleBox(), "Water all plants");
      await act(async () => {
        fireEvent.click(saveButton(/save changes/i));
      });

      // Then: the full edit is sent and the dialog closes
      expect(updateTodo).toHaveBeenCalledWith(
        "todo_a",
        expect.objectContaining({
          title: "Water all plants",
          dueDate: "2030-01-07",
          estimateMinutes: 15,
          recurrence: { kind: "weekly", weekdays: [1, 4] },
        }),
      );
      expect(onClose).toHaveBeenCalled();
    });

    it("stays open when the store refuses the save", async () => {
      // Given: a store that refuses the create
      const createTodo = vi.fn(async () => false);
      const { onClose } = renderEditor({ createTodo });

      // When: the user adds a todo
      type(titleBox(), "Book dentist");
      await act(async () => {
        fireEvent.click(saveButton());
      });

      // Then: the dialog stays so nothing typed is lost
      expect(createTodo).toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe("inline validation", () => {
    it("asks for a title after the user clears it", () => {
      // Given: the user typed a title
      renderEditor();
      type(titleBox(), "Draft");

      // When: they clear it and leave the box
      type(titleBox(), "   ");
      fireEvent.blur(titleBox());

      // Then: the title error shows and Add is disabled
      expect(screen.getByText("Give the todo a title.")).toBeTruthy();
      expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    });

    it("rejects a title longer than 120 characters", () => {
      // Given / When: a 121-character title
      renderEditor();
      type(titleBox(), "a".repeat(121));

      // Then: the limit is explained and Add is disabled
      expect(screen.getByText(/120 characters or fewer/)).toBeTruthy();
      expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    });

    it("accepts a title of exactly 120 characters", () => {
      // Given / When: a 120-character title
      renderEditor();
      type(titleBox(), "a".repeat(120));

      // Then: Add is enabled
      expect((saveButton() as HTMLButtonElement).disabled).toBe(false);
    });

    it.each([
      ["0", true],
      ["1", false],
      ["1440", false],
      ["1441", true],
      ["2.5", true],
    ])("estimate %s minutes shows an error: %s", (minutes, showsError) => {
      // Given: a valid title
      renderEditor();
      type(titleBox(), "Deep work");

      // When: the estimate is typed
      type(screen.getByRole("spinbutton", { name: /estimate/i }), minutes);

      // Then: only out-of-range or fractional estimates are refused
      expect(Boolean(screen.queryByText(/whole minutes from 1 to 1440/))).toBe(showsError);
      expect((saveButton() as HTMLButtonElement).disabled).toBe(showsError);
    });

    it("needs a due date before a todo can repeat", () => {
      // Given: a titled todo with no due date
      renderEditor();
      type(titleBox(), "Water plants");

      // When: the user makes it repeat daily
      fireEvent.change(screen.getByRole("combobox", { name: /repeats/i }), { target: { value: "daily" } });

      // Then: the due-date rule is explained until a date is set
      expect(screen.getByText("A repeating todo needs a due date.")).toBeTruthy();
      expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
      type(screen.getByLabelText(/due date/i), "2030-01-07");
      expect(screen.queryByText("A repeating todo needs a due date.")).toBeNull();
      expect((saveButton() as HTMLButtonElement).disabled).toBe(false);
    });

    it("needs at least one weekday for a weekly repeat", () => {
      // Given: a dated todo set to repeat weekly
      renderEditor();
      type(titleBox(), "Water plants");
      type(screen.getByLabelText(/due date/i), "2030-01-07");
      fireEvent.change(screen.getByRole("combobox", { name: /repeats/i }), { target: { value: "weekly" } });

      // Then: no weekday picked yet is an error
      expect(screen.getByText("Pick at least one weekday.")).toBeTruthy();

      // When: Wednesday is picked
      fireEvent.click(screen.getByRole("checkbox", { name: "Wednesday" }));

      // Then: the error clears and Add works
      expect(screen.queryByText("Pick at least one weekday.")).toBeNull();
      expect((saveButton() as HTMLButtonElement).disabled).toBe(false);
    });
  });

  describe("links and saving", () => {
    it("passes the chosen habits, identities and repeat rule to createTodo", async () => {
      // Given: a user with a habit voting for "runner"
      const createTodo = vi.fn(async () => true);
      const { onClose } = renderEditor({ createTodo });

      // When: they fill the form, link the habit and identity, and add it
      type(titleBox(), "  Lay out kit  ");
      type(screen.getByLabelText(/due date/i), "2030-01-07");
      fireEvent.change(screen.getByRole("combobox", { name: /repeats/i }), { target: { value: "monthly" } });
      type(screen.getByRole("spinbutton", { name: /day of the month/i }), "31");
      fireEvent.click(screen.getByRole("checkbox", { name: "Morning run" }));
      fireEvent.click(screen.getByRole("checkbox", { name: /I am runner/i }));
      fireEvent.click(screen.getByRole("switch", { name: "Favourite" }));
      await act(async () => {
        fireEvent.click(saveButton());
      });

      // Then: the store receives exactly what was chosen, trimmed
      expect(createTodo).toHaveBeenCalledWith({
        title: "Lay out kit",
        notes: "",
        favorite: true,
        dueDate: "2030-01-07",
        weekOf: null,
        estimateMinutes: null,
        recurrence: { kind: "monthly", day: 31 },
        habitIds: ["habit_run"],
        identities: ["runner"],
        requestId: expect.any(String),
      });
      expect(onClose).toHaveBeenCalled();
    });

    it("schedules one todo on several picked days without copying it", async () => {
      // Given: today is Wednesday 9 January 2030 and a todo is due today
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2030, 0, 9, 12));
      const todo = testTodo({ id: "todo_a", title: "Stretch", dueDate: "2030-01-09" });
      const updateTodo = vi.fn(async () => true);
      renderEditor({ updateTodo, todos: [todo] }, todo);

      // When: "On specific days" is chosen, the rest of this week's weekdays and next Monday are picked
      fireEvent.change(screen.getByRole("combobox", { name: /repeats/i }), { target: { value: "dates" } });
      fireEvent.click(screen.getByRole("button", { name: "Weekdays this week" }));
      fireEvent.click(screen.getByRole("button", { name: "Monday, January 14" }));
      await act(async () => {
        fireEvent.click(saveButton(/save changes/i));
      });

      // Then: the separate due-date box is hidden, and the store gets one todo due today
      // that comes back on each picked day
      expect(screen.queryByLabelText(/due date/i)).toBeNull();
      expect(updateTodo).toHaveBeenCalledWith(
        "todo_a",
        expect.objectContaining({
          dueDate: "2030-01-09",
          recurrence: { kind: "dates", dates: ["2030-01-09", "2030-01-10", "2030-01-11", "2030-01-14"] },
        }),
      );
      vi.useRealTimers();
    });

    it("needs at least one picked day and blocks days in the past", () => {
      // Given: today is Wednesday 9 January 2030 and a new todo set to "On specific days"
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2030, 0, 9, 12));
      renderEditor();
      type(titleBox(), "Stretch");
      fireEvent.change(screen.getByRole("combobox", { name: /repeats/i }), { target: { value: "dates" } });

      // Then: no day picked is an error, and Tuesday (yesterday) can't be picked
      expect(screen.getByText("Pick at least one day.")).toBeTruthy();
      expect((screen.getByRole("button", { name: "Tuesday, January 8" }) as HTMLButtonElement).disabled).toBe(true);
      expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
      vi.useRealTimers();
    });
  });

  describe("caps", () => {
    it("explains the 50-open cap and disables Add", () => {
      // Given / When: 50 open todos already
      renderEditor({ todos: openTodos(50) });
      type(titleBox(), "One more");

      // Then: the cap message shows and Add is disabled
      expect(screen.getByText(/already have 50 open todos/)).toBeTruthy();
      expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    });

    it("explains the 10-repeating cap only once the todo is set to repeat", () => {
      // Given: 10 open repeating todos
      renderEditor({ todos: openTodos(10, 10) });
      type(titleBox(), "Stretch");
      type(screen.getByLabelText(/due date/i), "2030-01-07");
      expect(screen.queryByText(/already have 10 repeating todos/)).toBeNull();

      // When: the new todo is set to repeat
      fireEvent.change(screen.getByRole("combobox", { name: /repeats/i }), { target: { value: "daily" } });

      // Then: the recurring cap is explained
      expect(screen.getByText(/already have 10 repeating todos/)).toBeTruthy();
      expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it("closes on Cancel", () => {
    // Given: the editor is open
    const { onClose } = renderEditor();

    // When: the user cancels
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    // Then: it asks to close
    expect(onClose).toHaveBeenCalled();
  });
});
