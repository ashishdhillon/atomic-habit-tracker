import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreContextProvider } from "@/components/StoreProvider";
import { testStoreContext, testTodo } from "@/lib/test/fixtures";
import type { StoreState, Todo } from "@/lib/types";

import { TodoBoard } from "../board/TodoBoard";

/**
 * Component tests for the Board tab: To do / Doing / Done columns, the
 * "Move to..." menu (the no-drag way to move a card) and the screen-reader
 * announcements for keyboard dragging.
 *
 * jsdom has no layout (every element measures 0x0), so dnd-kit cannot work
 * out which column a keyboard-dragged card is over. We therefore check that a
 * keyboard drag starts and cancels with the right announcements, and cover the
 * actual moving through the menu plus the pure `resolveDrop` tests.
 */

const TODAY = "2030-01-09";

function renderBoard(todos: Todo[], store: Partial<StoreState> = {}) {
  const context = testStoreContext({ todos, ...store });
  const onEdit = vi.fn();
  render(
    <StoreContextProvider value={context}>
      <TodoBoard todos={todos} today={TODAY} habits={[]} onEdit={onEdit} />
    </StoreContextProvider>,
  );
  return { context, onEdit };
}

const column = (name: string) => screen.getByRole("region", { name: new RegExp(`^${name}`) });
const cardTitles = (name: string) =>
  within(column(name))
    .queryAllByRole("listitem")
    .map((card) => card.querySelector("span")?.textContent);

describe("TodoBoard", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("puts each todo in its status column, in position order", () => {
    // Given: todos in every status, two of them out of order in To do
    renderBoard([
      testTodo({ id: "b", title: "Second", position: 2 }),
      testTodo({ id: "a", title: "First", position: 1 }),
      testTodo({ id: "c", title: "Working", status: "doing" }),
      testTodo({ id: "d", title: "Finished", status: "done", completedOn: TODAY }),
    ]);

    // Then: the three columns show their todos
    expect(cardTitles("To do")).toEqual(["First", "Second"]);
    expect(cardTitles("Doing")).toEqual(["Working"]);
    expect(cardTitles("Done")).toEqual(["Finished"]);
  });

  it("moves a card to the bottom of another column with the Move to menu and confirms it", async () => {
    // Given: one card in To do and one already in Doing at position 4
    const placeTodo = vi.fn(async () => true);
    const showToast = vi.fn();
    renderBoard(
      [testTodo({ id: "a", title: "Stretch" }), testTodo({ id: "c", title: "Working", status: "doing", position: 4 })],
      { placeTodo, showToast },
    );

    // When: the user opens "Move to..." on Stretch and picks Doing
    fireEvent.click(screen.getByRole("button", { name: 'Move "Stretch" to…' }));
    const menu = screen.getByRole("menu", { name: 'Move "Stretch" to' });
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Doing" }));

    // Then: the store moves it and renumbers Doing with it below the existing card, and a toast confirms it
    expect(placeTodo).toHaveBeenCalledWith("a", { status: "doing" }, ["c", "a"]);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Moved to Doing", "Stretch"));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("completes a todo by moving it to Done", () => {
    // Given: an open todo
    const placeTodo = vi.fn(async () => true);
    renderBoard([testTodo({ id: "a", title: "Stretch" })], { placeTodo });

    // When: it is moved to Done
    fireEvent.click(screen.getByRole("button", { name: 'Move "Stretch" to…' }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Done" }));

    // Then: the store is asked to set its status to done (the server completes it)
    expect(placeTodo).toHaveBeenCalledWith("a", { status: "done" }, ["a"]);
  });

  it("does not confirm a move the server refused", async () => {
    // Given: the server refuses the move
    const placeTodo = vi.fn(async () => false);
    const showToast = vi.fn();
    renderBoard([testTodo({ id: "a", title: "Stretch" })], { placeTodo, showToast });

    // When: the user moves it
    fireEvent.click(screen.getByRole("button", { name: 'Move "Stretch" to…' }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Doing" }));

    // Then: no "Moved" toast (the store shows its own error toast)
    await waitFor(() => expect(placeTodo).toHaveBeenCalled());
    expect(showToast).not.toHaveBeenCalled();
  });

  it("only offers the other columns and works from the keyboard", () => {
    // Given: a card in Doing
    renderBoard([testTodo({ id: "a", title: "Stretch", status: "doing" })]);
    const trigger = screen.getByRole("button", { name: 'Move "Stretch" to…' });

    // When: the menu opens
    fireEvent.click(trigger);
    const items = screen.getAllByRole("menuitem");

    // Then: it lists To do and Done (not Doing), focuses the first, and arrows move focus
    expect(items.map((item) => item.textContent)).toEqual(["To do", "Done"]);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1], { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[0]);

    // When: Escape is pressed / Then: the menu closes and focus returns to the button
    fireEvent.keyDown(items[0], { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes the menu on Tab without trapping focus", () => {
    // Given: an open Move to menu
    renderBoard([testTodo({ id: "a", title: "Stretch" })]);
    const trigger = screen.getByRole("button", { name: 'Move "Stretch" to…' });
    fireEvent.click(trigger);

    // When: Tab is pressed on a choice
    const notCancelled = fireEvent.keyDown(screen.getAllByRole("menuitem")[0], { key: "Tab" });

    // Then: the menu closes, focus sits on the trigger and the browser's Tab is not blocked
    expect(notCancelled).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("reorders a card one place within its column without dragging", () => {
    // Given: two open cards in To do and one done card
    const placeTodo = vi.fn(async () => true);
    renderBoard(
      [
        testTodo({ id: "a", title: "First", position: 0 }),
        testTodo({ id: "b", title: "Second", position: 1 }),
        testTodo({ id: "d", title: "Finished", status: "done", completedOn: TODAY }),
      ],
      { placeTodo },
    );

    // When: the user opens the menu on the second card
    fireEvent.click(screen.getByRole("button", { name: 'Move "Second" to…' }));
    const items = screen.getAllByRole("menuitem").map((item) => item.textContent);

    // Then: it offers Move up (not Move down, it is last) before the other columns
    expect(items).toEqual(["Move up", "Doing", "Done"]);

    // When: Move up is picked / Then: To do is saved as Second, First without a status change
    fireEvent.click(screen.getByRole("menuitem", { name: "Move up" }));
    expect(placeTodo).toHaveBeenCalledWith("b", null, ["b", "a"]);

    // And: done cards (sorted by completion) are never offered a step
    fireEvent.click(screen.getByRole("button", { name: 'Move "Finished" to…' }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["To do", "Doing"]);
  });

  it("puts focus on the moved card's Move to button in its new column", async () => {
    // Given: a card in To do whose move re-renders it into Doing
    const todo = testTodo({ id: "a", title: "Stretch" });
    const context = testStoreContext({ todos: [todo] });
    const view = (todos: Todo[]) => (
      <StoreContextProvider value={context}>
        <TodoBoard todos={todos} today={TODAY} habits={[]} onEdit={vi.fn()} />
      </StoreContextProvider>
    );
    const { rerender } = render(view([todo]));
    context.placeTodo = vi.fn(async () => {
      rerender(view([{ ...todo, status: "doing" }]));
      return true;
    });
    rerender(view([todo]));

    // When: the user moves it to Doing from the menu
    fireEvent.click(screen.getByRole("button", { name: 'Move "Stretch" to…' }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Doing" }));

    // Then: focus lands on the card's Move to button inside Doing
    await waitFor(() => {
      const moved = within(column("Doing")).getByRole("button", { name: 'Move "Stretch" to…' });
      expect(document.activeElement).toBe(moved);
    });
  });

  it("opens the editor from a card", () => {
    // Given: a card
    const todo = testTodo({ id: "a", title: "Stretch" });
    const { onEdit } = renderBoard([todo]);

    // When: Edit is clicked / Then: the page is asked to edit that todo
    fireEvent.click(screen.getByRole("button", { name: 'Edit "Stretch"' }));
    expect(onEdit).toHaveBeenCalledWith(todo);
  });
});

describe("TodoBoard keyboard dragging", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "requestAnimationFrame"] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("announces picking a card up with Space and cancelling with Escape, without moving it", async () => {
    // Given: a card on the board
    const placeTodo = vi.fn(async () => true);
    renderBoard([testTodo({ id: "a", title: "Stretch" })], { placeTodo });
    const handle = screen.getByRole("button", { name: 'Drag "Stretch"' });

    // When: the grip is focused and Space is pressed
    handle.focus();
    fireEvent.keyDown(handle, { code: "Space", key: " " });
    await act(async () => {
      vi.runOnlyPendingTimers();
    });

    // Then: screen readers hear that it was picked up
    expect(document.body.textContent).toContain('Picked up "Stretch".');

    // When: Escape is pressed
    fireEvent.keyDown(handle, { code: "Escape", key: "Escape" });
    await act(async () => {
      vi.runOnlyPendingTimers();
    });

    // Then: the cancel is announced and nothing is saved
    expect(document.body.textContent).toContain('Moving "Stretch" was cancelled.');
    expect(placeTodo).not.toHaveBeenCalled();
  });

  it("never auto-scrolls the Board, which has no today column", () => {
    // Given: a spy on scrolling (jsdom has no layout)
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    // When: the board renders
    renderBoard([testTodo({ id: "a", title: "Stretch" })]);

    // Then: nothing is scrolled
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
