import { beforeEach, describe, expect, it, vi } from "vitest";

// The data sources and the notification repository are faked; the action code is real.
const mocks = vi.hoisted(() => ({
  requireUserId: vi.fn(),
  listHabits: vi.fn(),
  listFormationVerdicts: vi.fn(),
  listPets: vi.fn(),
  listJournalEntries: vi.fn(),
  listTodos: vi.fn(),
  listNotifications: vi.fn(),
  syncNotifications: vi.fn(),
  markNotificationRead: vi.fn(),
  dismissNotifications: vi.fn(),
  restoreNotifications: vi.fn(),
  shouldSync: vi.fn(),
  recordSync: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({ requireUserId: mocks.requireUserId }));
vi.mock("@/features/habits/server", () => ({ listHabits: mocks.listHabits, listFormationVerdicts: mocks.listFormationVerdicts }));
vi.mock("@/features/pet/server", () => ({ listPets: mocks.listPets }));
vi.mock("@/features/reflection/server", () => ({ listJournalEntries: mocks.listJournalEntries }));
vi.mock("@/features/todos/server", () => ({ listTodos: mocks.listTodos }));
vi.mock("@/features/notifications/server", () => ({
  listNotifications: mocks.listNotifications,
  syncNotifications: mocks.syncNotifications,
  markNotificationRead: mocks.markNotificationRead,
  dismissNotifications: mocks.dismissNotifications,
  restoreNotifications: mocks.restoreNotifications,
  shouldSync: mocks.shouldSync,
  recordSync: mocks.recordSync,
}));

import {
  clearNotificationsAction,
  dismissNotificationsAction,
  loadNotificationsAction,
  markNotificationReadAction,
  restoreNotificationsAction,
} from "../actions";

describe("notification actions", () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.requireUserId.mockResolvedValue("user_1");
    for (const list of [mocks.listHabits, mocks.listFormationVerdicts, mocks.listPets, mocks.listJournalEntries, mocks.listTodos]) {
      list.mockResolvedValue([]);
    }
    mocks.listNotifications.mockResolvedValue([{ id: "n1" }]);
    mocks.syncNotifications.mockResolvedValue(0);
    mocks.shouldSync.mockReturnValue(true);
  });

  it("syncs, records the throttle and lists the user's cards", async () => {
    const cards = await loadNotificationsAction({ day: "2030-06-10", hour: 9 });
    expect(cards).toEqual([{ id: "n1" }]);
    expect(mocks.syncNotifications).toHaveBeenCalledWith("user_1", [], expect.any(Number));
    expect(mocks.recordSync).toHaveBeenCalledWith("user_1", expect.any(Number));
    expect(mocks.listNotifications).toHaveBeenCalledWith("user_1", expect.any(Number));
  });

  it("skips the sync while throttled (no storm on reload)", async () => {
    mocks.shouldSync.mockReturnValue(false);
    await loadNotificationsAction({});
    expect(mocks.syncNotifications).not.toHaveBeenCalled();
    expect(mocks.listNotifications).toHaveBeenCalledOnce();
  });

  it("still lists cards when the sync fails, and leaves the throttle open to retry", async () => {
    mocks.listPets.mockRejectedValue(new Error("pets down"));
    await expect(loadNotificationsAction({})).resolves.toEqual([{ id: "n1" }]);
    expect(mocks.recordSync).not.toHaveBeenCalled();
  });

  it("throws when the cards cannot be read, so the inbox can offer a retry", async () => {
    mocks.listNotifications.mockRejectedValue(new Error("db down"));
    await expect(loadNotificationsAction({})).rejects.toThrow("db down");
  });

  it("rejects an invalid clock", async () => {
    await expect(loadNotificationsAction({ hour: 25 })).rejects.toThrow();
    expect(mocks.listNotifications).not.toHaveBeenCalled();
  });

  it("requires a signed-in user for every action", async () => {
    mocks.requireUserId.mockRejectedValue(new Error("Unauthorized"));
    await expect(loadNotificationsAction({})).rejects.toThrow("Unauthorized");
    await expect(markNotificationReadAction("n1")).rejects.toThrow("Unauthorized");
    await expect(dismissNotificationsAction(["n1"])).rejects.toThrow("Unauthorized");
    await expect(clearNotificationsAction()).rejects.toThrow("Unauthorized");
    await expect(restoreNotificationsAction(["n1"])).rejects.toThrow("Unauthorized");
    expect(mocks.dismissNotifications).not.toHaveBeenCalled();
  });

  it("scopes mutations to the signed-in user", async () => {
    mocks.markNotificationRead.mockResolvedValue(true);
    mocks.dismissNotifications.mockResolvedValue(["n1"]);
    mocks.restoreNotifications.mockResolvedValue(1);
    expect(await markNotificationReadAction("n1")).toBe(true);
    expect(await dismissNotificationsAction(["n1"])).toEqual(["n1"]);
    expect(await clearNotificationsAction()).toEqual(["n1"]);
    expect(await restoreNotificationsAction(["n1"])).toBe(1);
    expect(mocks.dismissNotifications).toHaveBeenCalledWith("user_1", ["n1"], expect.any(Number));
    expect(mocks.dismissNotifications).toHaveBeenCalledWith("user_1", "all", expect.any(Number));
    expect(mocks.restoreNotifications).toHaveBeenCalledWith("user_1", ["n1"], expect.any(Number));
  });

  it("rejects malformed ids", async () => {
    await expect(markNotificationReadAction("")).rejects.toThrow();
    await expect(dismissNotificationsAction([])).rejects.toThrow();
    await expect(restoreNotificationsAction(Array.from({ length: 51 }, (_, i) => `n${i}`))).rejects.toThrow();
    expect(mocks.dismissNotifications).not.toHaveBeenCalled();
    expect(mocks.restoreNotifications).not.toHaveBeenCalled();
  });
});
