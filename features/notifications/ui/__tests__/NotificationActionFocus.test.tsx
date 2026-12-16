import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const params = vi.hoisted(() => ({ value: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => params.value }));

import { NotificationActionFocus } from "../NotificationActionFocus";

describe("NotificationActionFocus", () => {
  beforeEach(() => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 0;
    });
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  function page() {
    return (
      <>
        <button data-notify-action="feed" data-notify-ref="p1">Feed Mochi</button>
        <button data-notify-action="feed" data-notify-ref="p2">Feed Bean</button>
        <input data-notify-action="write-entry" aria-label="Title" />
      </>
    );
  }

  it("focuses the control for the linked action and entity", () => {
    params.value = new URLSearchParams("action=feed&ref=p2");
    const { getByText } = render(<>{page()}<NotificationActionFocus /></>);
    expect(document.activeElement).toBe(getByText("Feed Bean"));
  });

  it("focuses an action without a ref", () => {
    params.value = new URLSearchParams("action=write-entry");
    const { getByLabelText } = render(<>{page()}<NotificationActionFocus /></>);
    expect(document.activeElement).toBe(getByLabelText("Title"));
  });

  it("does nothing when the target is gone or the action is unknown", () => {
    params.value = new URLSearchParams("action=feed&ref=deleted");
    render(<>{page()}<NotificationActionFocus /></>);
    expect(document.activeElement).toBe(document.body);
    cleanup();
    params.value = new URLSearchParams('action="]injected');
    render(<>{page()}<NotificationActionFocus /></>);
    expect(document.activeElement).toBe(document.body);
  });
});
