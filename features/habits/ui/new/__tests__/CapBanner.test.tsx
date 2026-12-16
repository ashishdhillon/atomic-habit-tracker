import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CAP_EXPLANATION, CapBanner } from "../CapBanner";

afterEach(cleanup);

describe("CapBanner", () => {
  it("is a non-alarming note that names the limit and both ways to free a slot", () => {
    render(<CapBanner />);

    const note = screen.getByRole("note");
    expect(note.textContent).toMatch(/maximum of 3 active habits/i);
    expect(note.textContent).toMatch(/Induct one into the Hall of Fame/);
    expect(note.textContent).toMatch(/archive one to free a slot/);
  });

  it("reveals the longer explanation on demand from a labelled help button", () => {
    render(<CapBanner />);

    const trigger = screen.getByRole("button", { name: "Why can't I add a habit?" });
    expect(screen.queryByText(CAP_EXPLANATION)).toBeNull();
    fireEvent.click(trigger);
    expect(screen.getByText(CAP_EXPLANATION)).toBeTruthy();
  });

  it("explains that inducted habits stay on the dashboard and archiving also frees a slot", () => {
    expect(CAP_EXPLANATION).toMatch(/at most 3 active habits/);
    expect(CAP_EXPLANATION).toMatch(/inducted into the Hall of Fame it still counts on your dashboard but frees a slot/);
    expect(CAP_EXPLANATION).toMatch(/Archiving a habit also frees a slot/);
  });
});
