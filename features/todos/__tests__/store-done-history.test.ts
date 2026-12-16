import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useTodosSlice } from "@/features/todos/store";

/** The summarised done history passes straight from the snapshot to the store. */

vi.mock("@/features/todos/actions", () => ({}));

describe("todos store: summarised done history", () => {
  it("exposes the snapshot's monthly totals and cleanup flag", () => {
    const doneHistory = { months: [{ month: "2029-07", count: 3 }], cleanupPending: true };
    const view = renderHook(() => useTodosSlice({ todos: [], doneHistory }, vi.fn()));
    expect(view.result.current.doneHistory).toEqual(doneHistory);
  });

  it("defaults to no history for snapshots without it", () => {
    const view = renderHook(() => useTodosSlice({ todos: [] }, vi.fn()));
    expect(view.result.current.doneHistory).toEqual({ months: [], cleanupPending: false });
  });
});
