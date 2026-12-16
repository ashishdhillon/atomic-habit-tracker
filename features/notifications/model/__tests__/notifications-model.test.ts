import { describe, expect, it } from "vitest";

import { localClock } from "../clock";
import { clip, expiryFor, isAllowedAction, isAllowedRoute } from "../kinds";
import { buildCandidates, type RuleInput } from "../rules";
import { resolveTarget, targetHref, type TargetState } from "../targets";

const NOW = Date.parse("2030-06-10T12:00:00.000Z");
const TODAY = "2030-06-10";
const YESTERDAY = "2030-06-09";

const habit = (patch: Partial<RuleInput["habits"][number]> = {}) => ({
  id: "h1",
  name: "Read",
  schedule: "Daily",
  createdAt: "2030-01-01T00:00:00.000Z",
  history: {} as RuleInput["habits"][number]["history"],
  ...patch,
});
const pet = (patch: Partial<RuleInput["pets"][number]> = {}) => ({
  id: "p1",
  name: "Mochi",
  satiety: 3,
  health: 100,
  isAlive: true,
  lastFedAt: `${TODAY}T08:00:00.000Z`,
  ...patch,
});
const input = (patch: Partial<RuleInput> = {}): RuleInput => ({
  habits: [],
  pets: [],
  todos: [],
  journal: [],
  verdicts: [],
  today: TODAY,
  yesterday: YESTERDAY,
  hour: 9,
  now: NOW,
  ...patch,
});
const keys = (i: RuleInput) => buildCandidates(i).map((c) => c.dedupKey);

describe("buildCandidates", () => {
  it("returns nothing when there is nothing to remind about", () => {
    expect(buildCandidates(input())).toEqual([]);
  });

  it("asks to feed a hungry or sick pet, but never a dead one", () => {
    // Given one starving pet, one sick pet and one dead pet
    const pets = [pet({ id: "a", satiety: 0 }), pet({ id: "b", health: 10 }), pet({ id: "c", satiety: 0, isAlive: false })];
    // Then only the living ones get a feed card linking to the feed action
    const cards = buildCandidates(input({ pets }));
    expect(cards.map((c) => c.dedupKey)).toEqual([`pet_care:a:${TODAY}`, `pet_care:b:${TODAY}`]);
    expect(cards[0]).toMatchObject({ route: "/pet", action: "feed", entityId: "a" });
  });

  it("nudges a visit only in the evening for a pet not fed today", () => {
    const pets = [pet({ lastFedAt: `${YESTERDAY}T08:00:00.000Z` })];
    expect(keys(input({ pets, hour: 16 }))).toEqual([]);
    expect(keys(input({ pets, hour: 17 }))).toEqual([`pet_play:p1:${TODAY}`]);
    expect(keys(input({ pets: [pet()], hour: 18 }))).toEqual([]);
  });

  it("flags a due habit from noon until it is done", () => {
    expect(keys(input({ habits: [habit({ history: { [YESTERDAY]: true } })], hour: 11 }))).toEqual([]);
    const due = buildCandidates(input({ habits: [habit({ history: { [YESTERDAY]: true } })], hour: 12 }));
    expect(due).toEqual([expect.objectContaining({ kind: "habit_due", route: "/habits/h1", action: "check-in" })]);
    expect(keys(input({ habits: [habit({ history: { [YESTERDAY]: true, [TODAY]: true } })], hour: 15 }))).toEqual([]);
  });

  it("flags yesterday's miss, but not for a habit created today", () => {
    expect(keys(input({ habits: [habit()] }))).toEqual([`habit_missed:h1:${YESTERDAY}`]);
    expect(keys(input({ habits: [habit({ createdAt: `${TODAY}T07:00:00.000Z` })] }))).toEqual([]);
  });

  it("counts open todos due today or overdue in one card", () => {
    const todos = [
      { status: "todo", dueDate: TODAY },
      { status: "doing", dueDate: "2030-06-01" },
      { status: "done", dueDate: TODAY },
      { status: "todo", dueDate: "2030-06-11" },
      { status: "todo", dueDate: null },
    ] as RuleInput["todos"];
    expect(buildCandidates(input({ todos }))).toEqual([expect.objectContaining({ dedupKey: `todo_count:${TODAY}`, title: "2 todos are due" })]);
    expect(buildCandidates(input({ todos: todos.slice(0, 1) }))[0].title).toBe("1 todo is due");
  });

  it("celebrates recent formed habits only", () => {
    const verdicts = [
      { habitId: "h1", formed: true, reviewedAt: "2030-06-05T00:00:00.000Z" },
      { habitId: "h2", formed: false, reviewedAt: "2030-06-05T00:00:00.000Z" },
      { habitId: "h3", formed: true, reviewedAt: "2030-04-01T00:00:00.000Z" },
    ];
    const cards = buildCandidates(input({ verdicts, habits: [habit({ createdAt: `${TODAY}T00:00:00Z` })] }));
    expect(cards).toEqual([expect.objectContaining({ dedupKey: "achievement:h1", title: "Read joined the Hall of Fame", route: "/hall-of-fame" })]);
    expect(buildCandidates(input({ verdicts: verdicts.slice(0, 1) }))[0].title).toBe("A habit joined the Hall of Fame");
  });

  it("prompts journaling in the evening when today has no entry", () => {
    expect(keys(input({ hour: 18 }))).toEqual([]);
    expect(keys(input({ hour: 19 }))).toEqual([`journal:${TODAY}`]);
    expect(keys(input({ hour: 21, journal: [{ date: TODAY }] }))).toEqual([]);
  });

  it("produces identical dedup keys on every recompute (no storm on reload)", () => {
    const i = input({ hour: 20, habits: [habit()], pets: [pet({ satiety: 0 })] });
    expect(keys(i)).toEqual(keys(i));
  });

  it("clips very long habit names to fit the column limits", () => {
    const [card] = buildCandidates(input({ habits: [habit({ name: "x".repeat(300) })] }));
    expect(card.title.length).toBeLessThanOrEqual(80);
  });
});

describe("kinds helpers", () => {
  it("allows only the inbox's own in-app routes", () => {
    for (const ok of ["/pet", "/todos", "/journal", "/hall-of-fame", "/habits/abc_123"]) expect(isAllowedRoute(ok)).toBe(true);
    for (const bad of ["https://evil.test", "//evil.test", "/habits/../settings", "/pet?x=1", "/settings", ""]) expect(isAllowedRoute(bad)).toBe(false);
  });

  it("allows only known actions", () => {
    expect(isAllowedAction("feed")).toBe(true);
    expect(isAllowedAction("delete-account")).toBe(false);
  });

  it("expires achievements later than other cards", () => {
    expect(expiryFor("journal", NOW).getTime() - NOW).toBe(14 * 86_400_000);
    expect(expiryFor("achievement", NOW).getTime() - NOW).toBe(30 * 86_400_000);
  });

  it("clips with an ellipsis only when needed", () => {
    expect(clip("short", 10)).toBe("short");
    expect(clip("abcdefghijk", 5).length).toBeLessThanOrEqual(5);
  });
});

describe("resolveTarget", () => {
  const state = (patch: Partial<TargetState> = {}): TargetState => ({
    habits: [{ id: "h1", history: {} }],
    pets: [{ id: "p1", satiety: 0, health: 100, isAlive: true, lastFedAt: `${YESTERDAY}T00:00:00Z` }],
    todos: [{ status: "todo", dueDate: TODAY }],
    journal: [],
    verdicts: [{ habitId: "h1", formed: true }],
    today: TODAY,
    ...patch,
  });

  it("is ok while the action still applies", () => {
    for (const kind of ["pet_care", "pet_play"] as const) expect(resolveTarget({ kind, entityId: "p1" }, state())).toBe("ok");
    for (const kind of ["habit_due", "habit_missed", "achievement"] as const) expect(resolveTarget({ kind, entityId: "h1" }, state())).toBe("ok");
    expect(resolveTarget({ kind: "todo_count", entityId: null }, state())).toBe("ok");
    expect(resolveTarget({ kind: "journal", entityId: null }, state())).toBe("ok");
  });

  it("is missing when the pet, habit or achievement is gone", () => {
    expect(resolveTarget({ kind: "pet_care", entityId: "gone" }, state())).toBe("missing");
    expect(resolveTarget({ kind: "pet_play", entityId: "p1" }, state({ pets: [{ ...state().pets[0], isAlive: false }] }))).toBe("missing");
    expect(resolveTarget({ kind: "habit_due", entityId: "gone" }, state())).toBe("missing");
    expect(resolveTarget({ kind: "achievement", entityId: "h1" }, state({ verdicts: [] }))).toBe("missing");
  });

  it("is done when the action was already taken", () => {
    const fed = { id: "p1", satiety: 3, health: 100, isAlive: true, lastFedAt: `${TODAY}T08:00:00Z` };
    expect(resolveTarget({ kind: "pet_care", entityId: "p1" }, state({ pets: [fed] }))).toBe("done");
    expect(resolveTarget({ kind: "pet_play", entityId: "p1" }, state({ pets: [fed] }))).toBe("done");
    expect(resolveTarget({ kind: "habit_due", entityId: "h1" }, state({ habits: [{ id: "h1", history: { [TODAY]: true } }] }))).toBe("done");
    expect(resolveTarget({ kind: "todo_count", entityId: null }, state({ todos: [] }))).toBe("done");
    expect(resolveTarget({ kind: "journal", entityId: null }, state({ journal: [{ date: TODAY }] }))).toBe("done");
  });

  it("builds the page + action deep link", () => {
    expect(targetHref({ route: "/habits/h1", action: "check-in", entityId: "h1" })).toBe("/habits/h1?action=check-in&ref=h1");
    expect(targetHref({ route: "/journal", action: "write-entry", entityId: null })).toBe("/journal?action=write-entry");
  });
});

describe("localClock", () => {
  it("trusts a plausible browser day and hour", () => {
    expect(localClock(NOW, "2030-06-11", 1)).toEqual({ today: "2030-06-11", yesterday: "2030-06-10", hour: 1 });
  });

  it("falls back to server UTC for a far-off day or a bad hour", () => {
    expect(localClock(NOW, "2031-01-01", 3)).toEqual({ today: TODAY, yesterday: YESTERDAY, hour: 12 });
    expect(localClock(NOW, TODAY, 99).hour).toBe(12);
    expect(localClock(NOW, undefined, undefined).today).toBe(TODAY);
  });
});
