import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StoreContextProvider } from "@/components/StoreProvider";
import { testStoreContext, testTodo } from "@/lib/test/fixtures";
import type { StoreState } from "@/lib/types";

import { formatSummaryMonth } from "../todos/DoneHistory";
import { TodosView } from "../todos/TodosView";

vi.mock("../board/TodoBoard", () => ({ TodoBoard: () => null }));
vi.mock("../week/TodoWeek", () => ({ TodoWeek: () => null }));

/**
 * Done todos older than 90 days are condensed into monthly totals. The Done
 * section warns (with a backup link) while some still await that, and lists
 * the monthly totals once "Load older" has nothing left.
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
const months = [
  { month: "2029-07", count: 32 },
  { month: "2029-06", count: 1 },
];

describe("TodosView list: summarised done history", () => {
  afterEach(() => cleanup());

  it("shows the cleanup notice with a backup link while old todos await cleanup", () => {
    // Given
    renderView({ todos: [], hasMoreDoneTodos: true, doneHistory: { months: [], cleanupPending: true } });
    // When
    openDone();
    // Then
    const note = screen.getByRole("note");
    expect(note.textContent).toContain("older than 90 days are condensed into monthly totals");
    expect(within(note).getByRole("link", { name: "Download a backup" }).getAttribute("href")).toBe("/settings#data");
  });

  it("shows no notice when nothing awaits cleanup", () => {
    renderView({ todos: [testTodo({ status: "done", completedOn: "2030-01-08" })], doneHistory: { months: [], cleanupPending: false } });
    openDone();
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByRole("heading", { name: /Earlier/ })).toBeNull();
  });

  it("lists monthly totals, newest first, once Load older has nothing left", () => {
    // Given: only summarised history is left
    renderView({ todos: [], hasMoreDoneTodos: false, doneHistory: { months, cleanupPending: false } });
    // When
    openDone();
    // Then: no empty state, and each month shows its total
    expect(screen.queryByText("No todos yet")).toBeNull();
    const list = screen.getByRole("region", { name: "Earlier (monthly totals)" });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["July 202932 done", "June 20291 done"]);
  });

  it("holds the monthly totals back until detail history is fully loaded", () => {
    renderView({ todos: [], hasMoreDoneTodos: true, doneHistory: { months, cleanupPending: false } });
    openDone();
    expect(screen.getByRole("button", { name: "Load older" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Earlier (monthly totals)" })).toBeNull();
  });

  it("shows the empty state when there is no history at all", () => {
    renderView({ todos: [], hasMoreDoneTodos: false, doneHistory: { months: [], cleanupPending: false } });
    expect(screen.getByText("No todos yet")).toBeTruthy();
  });

  it("formats month keys and leaves malformed ones as they are", () => {
    expect(formatSummaryMonth("2029-12")).toBe("December 2029");
    expect(formatSummaryMonth("bad")).toBe("bad");
  });
});
