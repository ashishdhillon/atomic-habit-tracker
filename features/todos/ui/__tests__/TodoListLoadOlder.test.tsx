import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StoreContextProvider } from "@/components/StoreProvider";
import { testStoreContext, testTodo } from "@/lib/test/fixtures";
import type { StoreState } from "@/lib/types";

import { TodosView } from "../todos/TodosView";

vi.mock("../board/TodoBoard", () => ({ TodoBoard: () => null }));
vi.mock("../week/TodoWeek", () => ({ TodoWeek: () => null }));

/**
 * The Done section's "Load older" button: todos finished more than 30 days
 * ago are not loaded with the page, so this is how the user reaches them.
 */

function renderView(store: Partial<StoreState>) {
  const context = testStoreContext({ loadOlderDone: vi.fn(async () => {}), ...store });
  render(
    <StoreContextProvider value={context}>
      <TodosView />
    </StoreContextProvider>,
  );
  return context;
}

const openDone = () => fireEvent.click(screen.getByText("Done"));

describe("TodosView list: older done todos", () => {
  afterEach(() => cleanup());

  it("shows Load older in the Done section while there is more history and loads on click", () => {
    // Given: one recent done todo and older history on the server
    const context = renderView({
      todos: [testTodo({ status: "done", completedOn: "2030-01-08" })],
      hasMoreDoneTodos: true,
    });

    // When: the user opens Done and presses Load older
    openDone();
    fireEvent.click(screen.getByRole("button", { name: "Load older" }));

    // Then: the store fetches the next page
    expect(context.loadOlderDone).toHaveBeenCalledTimes(1);
  });

  it("hides Load older once all history is loaded", () => {
    // Given: done todos but nothing older left
    renderView({ todos: [testTodo({ status: "done", completedOn: "2030-01-08" })], hasMoreDoneTodos: false });

    // When
    openDone();

    // Then
    expect(screen.queryByRole("button", { name: "Load older" })).toBeNull();
  });

  it("still offers Load older when every loaded todo is gone but older history exists", () => {
    // Given: no loaded todos, but done todos from months ago
    renderView({ todos: [], hasMoreDoneTodos: true });

    // When
    openDone();

    // Then: the empty state is not shown and the older history is reachable
    expect(screen.queryByText("No todos yet")).toBeNull();
    expect(screen.getByRole("button", { name: "Load older" })).toBeTruthy();
  });
});
