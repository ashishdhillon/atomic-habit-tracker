import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { saveFormationVerdictAction } from "@/features/habits/actions";
import { useStore } from "@/lib/store";
import type { FormationVerdict } from "@/lib/types";

import { makeStoreTestHabit as makeHabit } from "@/lib/store/__tests__/store-test-helpers";

vi.mock("@/features/habits/actions", () => ({
  createHabitAction: vi.fn(),
  deleteHabitAction: vi.fn(),
  logCheckInAction: vi.fn(async () => null),
  saveFormationVerdictAction: vi.fn(),
  toggleHabitAction: vi.fn(async () => null),
  updateHabitAction: vi.fn(async () => null),
}));
vi.mock("@/features/stacks/actions", () => ({ applyStackMutationAction: vi.fn() }));
vi.mock("@/features/reflection/actions", () => ({
  createJournalEntryAction: vi.fn(),
  markLessonReadAction: vi.fn(),
  saveIdentityAction: vi.fn(),
  saveWeeklyReviewAction: vi.fn(),
  updateJournalEntryAction: vi.fn(),
}));
vi.mock("@/features/settings/actions", () => ({ savePreferencesAction: vi.fn() }));

const inducted: FormationVerdict = { habitId: "1", score: 5, reflection: "", formed: true, reviewedAt: "2030-01-01T00:00:00.000Z" };

function renderStore() {
  return renderHook(() =>
    useStore({
      habits: [makeHabit({})],
      journal: [],
      identity: { statement: "", values: [] },
      weeklyReview: { wentWell: "", smallestFix: "", identityVote: "", identities: [] },
      completedLessons: [],
      formationVerdicts: [inducted],
      preferences: {
        theme: "light", accentHue: 60, remindersEnabled: true, weeklyReviewNudge: true,
        accountabilityNudge: false, onboardingSeen: false, lessonMode: "sequential", timezone: "UTC",
      },
    }),
  );
}

describe("store formation verdict cap refusal", () => {
  it("rolls back and explains when un-inducting a habit would exceed the active cap", async () => {
    // Given: the server refuses the reactivation because all slots are taken
    vi.mocked(saveFormationVerdictAction).mockResolvedValue({ ok: false, reason: "cap" });
    const { result } = renderStore();

    // When: the inducted habit is re-reviewed as "keep practicing"
    act(() => result.current.saveFormationVerdict({ ...inducted, formed: false }));

    // Then: the habit stays inducted and a toast explains how to free a slot
    await waitFor(() => expect(result.current.toast?.msg).toBe("Couldn't move habit back to practice"));
    expect(result.current.toast?.sub).toBe("You already have 3 active habits. Archive or induct one to free a slot.");
    expect(result.current.formationVerdicts).toEqual([inducted]);
  });

  it("rolls back and asks to retry when the server is busy", async () => {
    vi.mocked(saveFormationVerdictAction).mockResolvedValue({ ok: false, reason: "busy" });
    const { result } = renderStore();

    act(() => result.current.saveFormationVerdict({ ...inducted, formed: false }));

    await waitFor(() => expect(result.current.toast?.msg).toBe("Couldn't save verdict"));
    expect(result.current.toast?.sub).toBe("The server is busy. Please try again in a moment.");
    expect(result.current.formationVerdicts).toEqual([inducted]);
  });

  it("rolls back only the refused habit's verdict, keeping one saved meanwhile for another habit", async () => {
    // Given: habit 1's save is refused only after habit 2's verdict has been saved
    let refuse!: () => void;
    const other: FormationVerdict = { ...inducted, habitId: "2", formed: false };
    vi.mocked(saveFormationVerdictAction)
      .mockReturnValueOnce(new Promise((resolve) => { refuse = () => resolve({ ok: false, reason: "cap" }); }))
      .mockResolvedValueOnce(other);
    const { result } = renderStore();

    act(() => result.current.saveFormationVerdict({ ...inducted, formed: false }));
    act(() => result.current.saveFormationVerdict(other));
    await waitFor(() => expect(result.current.formationVerdicts).toContainEqual(other));

    // When: habit 1's save is refused
    await act(async () => { refuse(); await Promise.resolve(); });

    // Then: habit 1 is back to its inducted verdict and habit 2's verdict survives
    await waitFor(() => expect(result.current.toast?.msg).toBe("Couldn't move habit back to practice"));
    expect(result.current.formationVerdicts).toHaveLength(2);
    expect(result.current.formationVerdicts).toEqual(expect.arrayContaining([inducted, other]));
  });

  it("removes the optimistic verdict on rollback when the habit had none before", async () => {
    vi.mocked(saveFormationVerdictAction).mockResolvedValue({ ok: false, reason: "busy" });
    const { result } = renderStore();

    act(() => result.current.saveFormationVerdict({ ...inducted, habitId: "3" }));

    await waitFor(() => expect(result.current.toast?.msg).toBe("Couldn't save verdict"));
    expect(result.current.formationVerdicts).toEqual([inducted]);
  });

  it("keeps the new verdict when the server accepts it", async () => {
    const saved = { ...inducted, formed: false };
    vi.mocked(saveFormationVerdictAction).mockResolvedValue(saved);
    const { result } = renderStore();

    act(() => result.current.saveFormationVerdict(saved));

    await waitFor(() => expect(saveFormationVerdictAction).toHaveBeenCalled());
    expect(result.current.formationVerdicts).toEqual([saved]);
    expect(result.current.toast).toBeNull();
  });

  it("leaves the store untouched and shows no Toast when the habit was not found", async () => {
    vi.mocked(saveFormationVerdictAction).mockResolvedValue(null);
    const { result } = renderStore();
    const next = { ...inducted, score: 3 };

    act(() => result.current.saveFormationVerdict(next));

    await waitFor(() => expect(saveFormationVerdictAction).toHaveBeenCalledWith(next));
    expect(result.current.formationVerdicts).toEqual([next]);
    expect(result.current.toast).toBeNull();
  });

  it("rolls back the optimistic verdict when the server action throws", async () => {
    vi.mocked(saveFormationVerdictAction).mockRejectedValue(new Error("network"));
    const { result } = renderStore();

    act(() => result.current.saveFormationVerdict({ ...inducted, formed: false }));

    await waitFor(() => expect(result.current.formationVerdicts).toEqual([inducted]));
  });
});
