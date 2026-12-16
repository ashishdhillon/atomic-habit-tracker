import { describe, expect, it } from "vitest";

import {
  CARE_ACTIONS,
  CARE_DECAY_PER_DAY,
  CARE_NEEDS,
  NEED_GUIDANCE,
  NEEDS,
  WORLD_POOL,
  advanceCare,
  applyCare,
  displayCare,
  emptyCareDay,
  flightEligibility,
  initialCare,
  isNeglected,
  normalizeCare,
  poolSpentRatio,
  simulateLife,
  simulatePet,
  usesLeft,
  type PetVitals,
} from "@/features/pet";

const DAY = 86_400_000;
const T0 = Date.UTC(2030, 0, 1);
const tuning = { metabolism: 1, resilience: 1 };

/** Healthy, well-fed vitals (3 days of food) at T0. */
const vitals = (overrides: Partial<PetVitals> = {}): PetVitals => ({
  satiety: 3,
  health: 100,
  lastSimAt: T0,
  lastFedAt: T0,
  bornAt: T0,
  isAlive: true,
  diedAt: null,
  ...overrides,
});

describe("care catalogue", () => {
  it("gives every world need guidance and every care need exactly one action", () => {
    for (const need of NEEDS) expect(NEED_GUIDANCE[need].length).toBeGreaterThan(10);
    for (const need of CARE_NEEDS) expect(CARE_ACTIONS.filter((a) => a.need === need)).toHaveLength(1);
  });

  it("uses the approved limits and supplies", () => {
    const limit = Object.fromEntries(CARE_ACTIONS.map((a) => [a.id, a.dailyLimit]));
    expect(limit).toEqual({ drink: 3, rest: 3, potty: 3, clean: 3, play: 3, talk: 5, cuddle: 5 });
    expect(WORLD_POOL).toEqual({ water: 6, soap: 3, toys: 4 });
    const free = CARE_ACTIONS.filter((a) => a.resource === null).map((a) => a.id);
    expect(free.sort()).toEqual(["cuddle", "potty", "rest", "talk"]);
  });
});

describe("advanceCare / normalizeCare", () => {
  it("decays each need at its own daily rate and never runs backwards", () => {
    const after = advanceCare(initialCare(), T0, T0 + DAY);
    for (const need of CARE_NEEDS) expect(after[need]).toBeCloseTo(80 - CARE_DECAY_PER_DAY[need]);
    expect(advanceCare(initialCare(), T0, T0 - DAY)).toEqual(initialCare());
  });

  it("keeps values below zero (down to a floor) so neglect time is remembered", () => {
    const after = advanceCare(initialCare(), T0, T0 + 100 * DAY);
    expect(after.thirst).toBe(-400);
    expect(displayCare(after.thirst)).toBe(0);
  });

  it("repairs missing or bad stored values", () => {
    expect(normalizeCare(null)).toEqual(initialCare());
    expect(normalizeCare({ thirst: "x", fun: 12, love: Number.NaN, energy: 999 })).toMatchObject({ thirst: 80, fun: 12, love: 80, energy: 100 });
  });
});

describe("applyCare", () => {
  it("restores the action's need and lifts a neglected need from zero, not from below", () => {
    const care = { ...initialCare(), thirst: -50 };
    expect(applyCare(care, "drink")?.thirst).toBe(40);
    expect(applyCare({ ...initialCare(), bladder: 70 }, "potty")?.bladder).toBe(100);
  });

  it("refuses a full need so nothing is wasted", () => {
    expect(applyCare({ ...initialCare(), love: 95 }, "cuddle")).toBeNull();
  });
});

describe("isNeglected", () => {
  it("only counts a need after a full day below the threshold", () => {
    expect(isNeglected("thirst", 19)).toBe(false);
    expect(isNeglected("thirst", -10)).toBe(false);
    expect(isNeglected("thirst", -11)).toBe(true);
  });
});

describe("simulatePet neglect drain", () => {
  it("is unchanged with no neglect", () => {
    const v = vitals({ health: 50 });
    expect(simulatePet(v, tuning, T0 + DAY, 0)).toEqual(simulatePet(v, tuning, T0 + DAY));
  });

  it("drains health while fed and pauses regen", () => {
    expect(simulatePet(vitals({ health: 50 }), tuning, T0 + DAY, 5).health).toBeCloseTo(45);
  });

  it("can kill a fed pet, pinning death to the exact moment", () => {
    const dead = simulatePet(vitals({ health: 5 }), tuning, T0 + 2 * DAY, 5);
    expect(dead.isAlive).toBe(false);
    expect(dead.diedAt).toBe(T0 + DAY);
  });

  it("adds to the starvation drain once the belly is empty", () => {
    const starving = vitals({ satiety: 0, health: 100 });
    expect(simulatePet(starving, tuning, T0 + DAY, 5).health).toBeCloseTo(70);
  });
});

describe("simulateLife", () => {
  it("matches simulatePet when there is no care state", () => {
    const v = vitals({ health: 60 });
    expect(simulateLife(v, undefined, tuning, T0 + DAY)).toEqual(simulatePet(v, tuning, T0 + DAY));
  });

  it("costs no health while all needs are cared for", () => {
    const life = simulateLife(vitals({ health: 60 }), { values: initialCare(), simAt: T0 }, tuning, T0 + DAY / 2);
    expect(life.health).toBeCloseTo(75);
  });

  it("starts the drain only once a need has been low for a day", () => {
    // Thirst at -9 becomes neglected after 1/30 day more; others stay fine.
    const care = { ...initialCare(), thirst: -9 };
    const start = T0 + DAY / 30;
    const life = simulateLife(vitals({ health: 50 }), { values: care, simAt: T0 }, tuning, start + DAY);
    // Regen for 1/30 day, then 5/day drain for one day.
    expect(life.health).toBeCloseTo(50 + 30 / 30 - 5);
  });

  it("drains per neglected need and is softened by resilience", () => {
    const care = Object.fromEntries(CARE_NEEDS.map((n) => [n, -400])) as ReturnType<typeof initialCare>;
    const life = simulateLife(vitals({ health: 100 }), { values: care, simAt: T0 }, { metabolism: 1, resilience: 2 }, T0 + DAY);
    expect(life.health).toBeCloseTo(100 - (7 * 5) / 2);
  });

  it("lets long neglect kill a well-fed pet", () => {
    const care = Object.fromEntries(CARE_NEEDS.map((n) => [n, -400])) as ReturnType<typeof initialCare>;
    const life = simulateLife(vitals({ health: 35 }), { values: care, simAt: T0 }, tuning, T0 + 3 * DAY);
    expect(life.isAlive).toBe(false);
    expect(life.diedAt).toBe(T0 + DAY);
  });

  it("never counts neglect before the care checkpoint (existing pets after the migration)", () => {
    const care = Object.fromEntries(CARE_NEEDS.map((n) => [n, 80])) as ReturnType<typeof initialCare>;
    const old = vitals({ health: 100, lastSimAt: T0 - 30 * DAY, satiety: 3 });
    const life = simulateLife(old, { values: care, simAt: T0 }, tuning, T0);
    expect(life).toEqual(simulatePet(old, tuning, T0));
  });

  it("leaves dead pets frozen", () => {
    const dead = vitals({ isAlive: false, health: 0, diedAt: T0 });
    expect(simulateLife(dead, { values: initialCare(), simAt: T0 }, tuning, T0 + DAY)).toBe(dead);
  });
});

describe("allowances and flights", () => {
  it("counts uses left per pet and action", () => {
    const status = { ...emptyCareDay(), usage: { p1: { drink: 2 } } };
    expect(usesLeft(status, "p1", "drink")).toBe(1);
    expect(usesLeft(status, "p2", "drink")).toBe(3);
    expect(usesLeft({ ...status, usage: { p1: { talk: 9 } } }, "p1", "talk")).toBe(0);
  });

  it("measures spent supplies", () => {
    expect(poolSpentRatio(WORLD_POOL)).toBe(0);
    expect(poolSpentRatio({ water: 0, soap: 0, toys: 0 })).toBe(1);
  });

  it("grants a supply flight only when earned and not used today", () => {
    const fresh = emptyCareDay();
    expect(flightEligibility(fresh)).toEqual({ eligible: false, reason: "not_earned" });
    expect(flightEligibility({ ...fresh, habitsDone: 1 })).toEqual({ eligible: true });
    expect(flightEligibility({ ...fresh, pool: { water: 1, soap: 0, toys: 1 } })).toEqual({ eligible: true });
    expect(flightEligibility({ ...fresh, pool: { water: 2, soap: 0, toys: 1 } }).eligible).toBe(false);
    expect(flightEligibility({ ...fresh, habitsDone: 3, flightsUsed: 1 })).toEqual({ eligible: false, reason: "used" });
  });
});
