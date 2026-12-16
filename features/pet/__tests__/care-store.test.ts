import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { carePetAction, flyWorldAction } from "@/features/pet/actions";
import { todayKey } from "@/lib/helpers";
import { useStore } from "@/lib/store";
import type { Pet, StoreSnapshot } from "@/lib/types";

import { makeLocalStorageMock } from "@/lib/store/__tests__/store-test-helpers";

/**
 * Store-level tests for pet care and supply flights: optimistic prediction,
 * reconcile with the server, and rollback with a clear reason on refusal.
 */

// Keep the store's server actions out of these unit tests entirely.
vi.mock("@/features/habits/actions", () => ({
  createHabitAction: vi.fn(),
  deleteHabitAction: vi.fn(),
  logCheckInAction: vi.fn(async () => null),
  saveFormationVerdictAction: vi.fn(),
  toggleHabitAction: vi.fn(async () => null),
  updateHabitAction: vi.fn(async () => null),
}));
vi.mock("@/features/stacks/actions", () => ({
  applyStackMutationAction: vi.fn(),
}));
vi.mock("@/features/reflection/actions", () => ({
  createJournalEntryAction: vi.fn(),
  markLessonReadAction: vi.fn(),
  saveIdentityAction: vi.fn(async (identity) => identity),
  saveWeeklyReviewAction: vi.fn(),
  updateJournalEntryAction: vi.fn(async () => null),
}));
vi.mock("@/features/settings/actions", () => ({
  savePreferencesAction: vi.fn(),
}));

vi.mock("@/features/pet/actions", () => ({
  adoptPetAction: vi.fn(),
  buryPetAction: vi.fn(),
  deletePetAction: vi.fn(),
  feedPetAction: vi.fn(),
  carePetAction: vi.fn(),
  flyWorldAction: vi.fn(),
}));

/** Build a Pet fixture, defaulting to a healthy, alive companion at `now`. */
function makePet(now: number, overrides: Partial<Pet> = {}): Pet {
  const iso = new Date(now).toISOString();
  return {
    id: "pet_1",
    name: "Pip",
    temperament: "calm",
    seed: 12345,
    totalFeeds: 5,
    satiety: 2,
    health: 100,
    bornAt: iso,
    lastFedAt: iso,
    lastSimAt: iso,
    isAlive: true,
    diedAt: null,
    ...overrides,
  };
}

/** A snapshot with a single pet and the supplied feeds-used count. */
function snapshotWith(pet: Pet, feedsByDay: Record<string, number> = {}): StoreSnapshot {
  return {
    habits: [],
    journal: [],
    identity: { statement: "", values: [] },
    weeklyReview: { wentWell: "", smallestFix: "", identityVote: "", identities: [] },
    weeklyReviews: [],
    completedLessons: [],
    formationVerdicts: [],
    preferences: {
      theme: "light",
      accentHue: 60,
      remindersEnabled: true,
      weeklyReviewNudge: true,
      accountabilityNudge: false,
      onboardingSeen: false,
      lessonMode: "sequential",
      timezone: "UTC",
    },
    pets: [pet],
    petFeedsUsedByDay: feedsByDay,
    petCareByDay: { [todayKey()]: { pool: { water: 1, soap: 3, toys: 4 }, flightsUsed: 0, habitsDone: 0, usage: {} } },
  };
}

const CARE = { thirst: 30, energy: 50, fun: 50, social: 50, bladder: 50, love: 50, hygiene: 50 };

describe("store pet care", () => {
  beforeEach(() => {
    Object.defineProperty(window, "localStorage", { configurable: true, value: makeLocalStorageMock() });
    vi.clearAllMocks();
  });

  it("predicts the care, the allowance and the supply before the server answers", () => {
    const now = Date.now();
    const pet = makePet(now, { care: CARE, careSimAt: new Date(now).toISOString() });
    vi.mocked(carePetAction).mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useStore(snapshotWith(pet)));

    act(() => {
      void result.current.carePet("pet_1", "drink");
    });

    expect(result.current.pets[0].care?.thirst).toBeCloseTo(70, 0);
    expect(result.current.petCareToday.pool.water).toBe(0);
    expect(result.current.petCareToday.usage.pet_1).toEqual({ drink: 1 });
    const [petId, action, requestId, day] = vi.mocked(carePetAction).mock.calls[0];
    expect([petId, action, day]).toEqual(["pet_1", "drink", todayKey()]);
    expect(requestId).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it("rolls back and explains a refusal, adopting the server's status", async () => {
    const now = Date.now();
    const pet = makePet(now, { care: CARE, careSimAt: new Date(now).toISOString() });
    const status = { pool: { water: 0, soap: 3, toys: 4 }, flightsUsed: 0, habitsDone: 0, usage: {} };
    vi.mocked(carePetAction).mockResolvedValue({ ok: false, reason: "depleted", status });
    const { result } = renderHook(() => useStore(snapshotWith(pet)));

    await act(async () => {
      await result.current.carePet("pet_1", "drink");
    });

    expect(result.current.pets[0].care?.thirst).toBe(30);
    expect(result.current.petCareToday).toEqual(status);
    expect(result.current.toast?.msg).toBe("Couldn't do that");
  });

  it("rolls back when the server call fails", async () => {
    const now = Date.now();
    const pet = makePet(now, { care: CARE, careSimAt: new Date(now).toISOString() });
    vi.mocked(carePetAction).mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useStore(snapshotWith(pet)));

    await act(async () => {
      await result.current.carePet("pet_1", "talk");
    });

    expect(result.current.pets[0].care?.social).toBe(50);
    expect(result.current.petCareToday.usage).toEqual({});
  });

  it("ignores an unknown action without calling the server", async () => {
    const { result } = renderHook(() => useStore(snapshotWith(makePet(Date.now()))));
    await act(async () => {
      await result.current.carePet("pet_1", "juggle");
    });
    expect(carePetAction).not.toHaveBeenCalled();
  });

  it("stores a granted flight's fresh supplies", async () => {
    const status = { pool: { water: 7, soap: 6, toys: 8 }, flightsUsed: 1, habitsDone: 1, usage: {} };
    vi.mocked(flyWorldAction).mockResolvedValue({ granted: true, status });
    const { result } = renderHook(() => useStore(snapshotWith(makePet(Date.now()))));

    await act(async () => {
      await result.current.flyWorld();
    });

    expect(flyWorldAction).toHaveBeenCalledWith(todayKey());
    expect(result.current.petCareToday).toEqual(status);
    expect(result.current.toast?.msg).toBe("Supply flight!");
  });

  it("keeps supplies on a refused flight and says it was scenery only", async () => {
    const status = { pool: { water: 1, soap: 3, toys: 4 }, flightsUsed: 1, habitsDone: 1, usage: {} };
    vi.mocked(flyWorldAction).mockResolvedValue({ granted: false, reason: "used", status });
    const { result } = renderHook(() => useStore(snapshotWith(makePet(Date.now()))));

    await act(async () => {
      await result.current.flyWorld();
    });

    expect(result.current.petCareToday.pool.water).toBe(1);
    expect(result.current.toast?.sub).toMatch(/scenery/);
  });
});
