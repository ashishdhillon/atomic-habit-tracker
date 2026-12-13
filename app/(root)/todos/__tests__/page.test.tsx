import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// The page is a thin shell; stand in for the view so this test only checks the route wiring.
vi.mock("@/features/todos/ui", () => ({ TodosView: () => <h1>Todos view</h1> }));

import TodosPage, { metadata } from "../page";

describe("/todos page", () => {
  it("renders the todos view with a page title", () => {
    // Given / When: the route renders
    render(<TodosPage />);

    // Then: the todos view is shown and the browser tab is named
    expect(screen.getByRole("heading", { name: "Todos view" })).toBeTruthy();
    expect(metadata.title).toBe("Todos · Atomic Habits");
  });
});
