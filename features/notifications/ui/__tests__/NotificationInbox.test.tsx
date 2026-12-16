import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { NotificationView } from "../../model/kinds";

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  read: vi.fn(),
  dismiss: vi.fn(),
  clear: vi.fn(),
  restore: vi.fn(),
  push: vi.fn(),
  showToast: vi.fn(),
  store: {} as Record<string, unknown>,
}));

vi.mock("../../actions", () => ({
  loadNotificationsAction: mocks.load,
  markNotificationReadAction: mocks.read,
  dismissNotificationsAction: mocks.dismiss,
  clearNotificationsAction: mocks.clear,
  restoreNotificationsAction: mocks.restore,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/components/StoreProvider", () => ({ useStoreContext: () => mocks.store }));
vi.mock("@/lib/helpers", () => ({ todayKey: () => "2030-06-10" }));

import { NotificationInbox } from "../NotificationInbox";

const card = (patch: Partial<NotificationView> = {}): NotificationView => ({
  id: "n1",
  kind: "habit_due",
  dedupKey: "habit_due:h1:2030-06-10",
  title: "Read is due today",
  body: "Two minutes counts.",
  route: "/habits/h1",
  action: "check-in",
  entityId: "h1",
  createdAt: "2030-06-10T12:00:00.000Z",
  read: false,
  ...patch,
});

const trigger = () => screen.getByRole("button", { name: /^Notifications/ });

async function openInbox() {
  await waitFor(() => expect(mocks.load).toHaveBeenCalled());
  fireEvent.click(trigger());
  return screen.getByRole("dialog", { name: "Notifications" });
}

describe("NotificationInbox", () => {
  beforeEach(() => {
    for (const fn of [mocks.load, mocks.read, mocks.dismiss, mocks.clear, mocks.restore, mocks.push, mocks.showToast]) fn.mockReset();
    mocks.store = {
      habits: [{ id: "h1", history: {} }],
      pets: [],
      todos: [],
      journal: [],
      formationVerdicts: [],
      showToast: mocks.showToast,
    };
    mocks.load.mockResolvedValue([card()]);
    mocks.read.mockResolvedValue(true);
    mocks.dismiss.mockResolvedValue(["n1"]);
    mocks.restore.mockResolvedValue(1);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("announces the unread count and opens a labelled dialog with focus inside", async () => {
    render(<NotificationInbox />);
    await waitFor(() => expect(trigger().getAttribute("aria-label")).toBe("Notifications, 1 unread"));
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    const dialog = await openInbox();
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement?.textContent).toBe("Notifications");
    expect(screen.getByTestId("inbox-backdrop")).toBeTruthy();
  });

  it("sends the browser's local day and hour, and loads only once across re-renders", async () => {
    const { rerender } = render(<NotificationInbox />);
    rerender(<NotificationInbox />);
    rerender(<NotificationInbox />);
    await waitFor(() => expect(mocks.load).toHaveBeenCalledTimes(1));
    expect(mocks.load).toHaveBeenCalledWith({ day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), hour: expect.any(Number) });
  });

  it.each([
    ["Escape", (dialog: HTMLElement) => fireEvent.keyDown(dialog, { key: "Escape" })],
    ["click-away", () => fireEvent.click(screen.getByTestId("inbox-backdrop"))],
    ["the button", () => fireEvent.click(trigger())],
  ])("closes via %s, undims and returns focus to the button", async (_name, closeIt) => {
    render(<NotificationInbox />);
    const dialog = await openInbox();
    closeIt(dialog);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByTestId("inbox-backdrop")).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("traps Tab inside the bubble", async () => {
    render(<NotificationInbox />);
    const dialog = await openInbox();
    await screen.findByText("Read is due today");
    const buttons = Array.from(dialog.querySelectorAll<HTMLElement>("button:not([disabled])"));
    buttons[buttons.length - 1].focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
  });

  it("shows the empty state", async () => {
    mocks.load.mockResolvedValue([]);
    render(<NotificationInbox />);
    await openInbox();
    expect(await screen.findByText("You're all caught up.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Clear all" })).toBeNull();
  });

  it("shows a failed load with a working retry", async () => {
    mocks.load.mockRejectedValueOnce(new Error("offline"));
    render(<NotificationInbox />);
    await openInbox();
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Read is due today")).toBeTruthy();
    expect(mocks.load).toHaveBeenCalledTimes(2);
  });

  it("deep-links to the page and action, marks read and closes", async () => {
    render(<NotificationInbox />);
    await openInbox();
    fireEvent.click(await screen.findByRole("button", { name: /Two minutes counts/ }));
    expect(mocks.push).toHaveBeenCalledWith("/habits/h1?action=check-in&ref=h1");
    expect(mocks.read).toHaveBeenCalledWith("n1");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger().getAttribute("aria-label")).toBe("Notifications");
  });

  it("opens only the page with a toast when the action was already done", async () => {
    mocks.store.habits = [{ id: "h1", history: { "2030-06-10": true } }];
    render(<NotificationInbox />);
    await openInbox();
    fireEvent.click(await screen.findByRole("button", { name: /Two minutes counts/ }));
    expect(mocks.push).toHaveBeenCalledWith("/habits/h1");
    expect(mocks.showToast).toHaveBeenCalledWith("Already done", "Read is due today");
  });

  it("explains a deleted destination instead of navigating, and lets the user dismiss it", async () => {
    mocks.store.habits = [];
    render(<NotificationInbox />);
    await openInbox();
    fireEvent.click(await screen.findByRole("button", { name: /Two minutes counts/ }));
    expect(mocks.push).not.toHaveBeenCalled();
    expect(screen.getByText(/no longer exists/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(mocks.dismiss).toHaveBeenCalledWith(["n1"]));
  });

  it("deletes a card, moves focus, and undoes within the window", async () => {
    mocks.load.mockResolvedValue([card(), card({ id: "n2", title: "Journal", kind: "journal", entityId: null, route: "/journal", action: "write-entry" })]);
    render(<NotificationInbox />);
    await openInbox();
    fireEvent.click(await screen.findByRole("button", { name: "Delete notification: Read is due today" }));
    await screen.findByText(/Notification deleted/);
    expect(screen.queryByText("Read is due today")).toBeNull();
    expect(document.activeElement?.textContent).toContain("Journal");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Read is due today")).toBeTruthy();
    expect(mocks.restore).toHaveBeenCalledWith(["n1"]);
  });

  it("hides the undo after the window passes", async () => {
    render(<NotificationInbox />);
    await openInbox();
    const del = await screen.findByRole("button", { name: "Delete notification: Read is due today" });
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(del);
    });
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("rolls back and explains when a delete fails", async () => {
    mocks.dismiss.mockRejectedValue(new Error("offline"));
    render(<NotificationInbox />);
    await openInbox();
    fireEvent.click(await screen.findByRole("button", { name: "Delete notification: Read is due today" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't delete");
    expect(screen.getByText("Read is due today")).toBeTruthy();
  });

  it("reports a failed undo", async () => {
    mocks.restore.mockRejectedValue(new Error("offline"));
    render(<NotificationInbox />);
    await openInbox();
    fireEvent.click(await screen.findByRole("button", { name: "Delete notification: Read is due today" }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't undo");
  });

  it("clears all cards and can undo it", async () => {
    mocks.clear.mockResolvedValue(["n1"]);
    render(<NotificationInbox />);
    await openInbox();
    await screen.findByText("Read is due today");
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(await screen.findByText("You're all caught up.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Read is due today")).toBeTruthy();
  });

  it("caps the badge text for large counts", async () => {
    mocks.load.mockResolvedValue(Array.from({ length: 12 }, (_, i) => card({ id: `n${i}` })));
    const { container } = render(<NotificationInbox />);
    await waitFor(() => expect(trigger().getAttribute("aria-label")).toBe("Notifications, 12 unread"));
    expect(container.textContent).toContain("9+");
  });
});
