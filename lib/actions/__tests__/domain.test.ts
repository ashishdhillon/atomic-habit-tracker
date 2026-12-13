import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { testFormationVerdict, testHabit, testIdentity, testJournalEntry, testPreferences, testWeeklyReview } from "@/lib/test/fixtures";

const mocks = vi.hoisted(() => ({
  requireUserId: vi.fn(),
  revalidatePath: vi.fn(),
  createHabit: vi.fn(),
  updateHabit: vi.fn(),
  archiveHabit: vi.fn(),
  upsertCheckIn: vi.fn(),
  getHabit: vi.fn(),
  createJournalEntry: vi.fn(),
  updateJournalEntry: vi.fn(),
  saveWeeklyReview: vi.fn(),
  saveIdentity: vi.fn(),
  markLessonComplete: vi.fn(),
  saveFormationVerdictRecord: vi.fn(),
  savePreferences: vi.fn(),
  dbHabitFindUnique: vi.fn(),
  dbHabitFindFirst: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

vi.mock("@/lib/auth/session", () => ({
  requireUserId: mocks.requireUserId,
}));

vi.mock("@/features/habits/server", () => ({
  createHabit: mocks.createHabit,
  updateHabit: mocks.updateHabit,
  archiveHabit: mocks.archiveHabit,
  upsertCheckIn: mocks.upsertCheckIn,
  getHabit: mocks.getHabit,
  saveFormationVerdict: mocks.saveFormationVerdictRecord,
}));

vi.mock("@/lib/db/client", () => ({
  db: {
    habit: {
      findUnique: mocks.dbHabitFindUnique,
      findFirst: mocks.dbHabitFindFirst,
    },
  },
}));

vi.mock("@/features/reflection/server", () => ({
  createJournalEntry: mocks.createJournalEntry,
  markLessonComplete: mocks.markLessonComplete,
  saveIdentity: mocks.saveIdentity,
  saveWeeklyReview: mocks.saveWeeklyReview,
  updateJournalEntry: mocks.updateJournalEntry,
}));
vi.mock("@/features/settings/server", () => ({
  savePreferences: mocks.savePreferences,
}));

describe("domain server actions", () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) {
      mock.mockReset();
    }
    mocks.requireUserId.mockResolvedValue("user_1");
  });

  it("creates habits for the authenticated user and revalidates app paths", async () => {
    const habit = testHabit({ id: "habit_new", name: "Read" });
    mocks.createHabit.mockResolvedValue({ ok: true, habit });
    const { createHabitAction } = await import("@/features/habits/actions");

    await expect(createHabitAction({ name: "Read", identity: "reader", cue: "After coffee" })).resolves.toEqual({ ok: true, habit });

    expect(mocks.createHabit).toHaveBeenCalledWith("user_1", expect.objectContaining({
      name: "Read",
      identity: "reader",
      cue: "After coffee",
      emoji: "•",
      schedule: "Daily",
    }));
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/habits");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/settings");
  });

  it("updates, archives, and toggles habits through user-scoped repository calls", async () => {
    const habit = testHabit({ id: "habit_1", name: "Updated" });
    mocks.updateHabit.mockResolvedValue(habit);
    mocks.archiveHabit.mockResolvedValue(habit);
    mocks.upsertCheckIn.mockResolvedValue(habit);
    const { deleteHabitAction, logCheckInAction, toggleHabitAction, updateHabitAction } = await import("@/features/habits/actions");

    await expect(updateHabitAction("habit_1", { name: "Updated" })).resolves.toEqual(habit);
    await expect(deleteHabitAction("habit_1")).resolves.toEqual(habit);
    await expect(toggleHabitAction("habit_1", "2030-01-02", true)).resolves.toEqual(habit);
    await expect(logCheckInAction("habit_1", "2030-01-02", { mood: 5, journal: "Good" })).resolves.toEqual(habit);

    expect(mocks.updateHabit).toHaveBeenCalledWith("user_1", "habit_1", { name: "Updated" });
    expect(mocks.archiveHabit).toHaveBeenCalledWith("user_1", "habit_1");
    expect(mocks.upsertCheckIn).toHaveBeenCalledWith("user_1", "habit_1", { dateKey: "2030-01-02", done: true });
    expect(mocks.upsertCheckIn).toHaveBeenCalledWith("user_1", "habit_1", {
      dateKey: "2030-01-02",
      done: true,
      mood: 5,
      journal: "Good",
    });
  });

  it("persists journal and weekly review actions and revalidates their routes", async () => {
    const entry = testJournalEntry({ id: "journal_1" });
    const review = testWeeklyReview();
    mocks.createJournalEntry.mockResolvedValue(entry);
    mocks.updateJournalEntry.mockResolvedValue({ ...entry, title: "Edited" });
    mocks.saveWeeklyReview.mockResolvedValue(review);
    const { createJournalEntryAction, saveWeeklyReviewAction, updateJournalEntryAction } = await import("@/features/reflection/actions");

    await expect(createJournalEntryAction({ date: "2030-01-02", title: "Small win" })).resolves.toEqual(entry);
    await expect(updateJournalEntryAction("journal_1", { title: "Edited" })).resolves.toMatchObject({ title: "Edited" });
    await expect(saveWeeklyReviewAction("2030-01-01", {
      wentWell: "A",
      smallestFix: "B",
      identityVote: "C",
      identities: [],
    })).resolves.toEqual(review);

    expect(mocks.createJournalEntry).toHaveBeenCalledWith("user_1", expect.objectContaining({ dateKey: "2030-01-02" }));
    expect(mocks.updateJournalEntry).toHaveBeenCalledWith("user_1", "journal_1", { title: "Edited" });
    expect(mocks.saveWeeklyReview).toHaveBeenCalledWith("user_1", expect.objectContaining({ weekStartKey: "2030-01-01" }));
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/journal");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/review");
  });

  it("strips date from journal update patches so entries stay anchored to their original day", async () => {
    // Given: an existing journal entry the server can update
    const entry = testJournalEntry({ id: "journal_2" });
    mocks.updateJournalEntry.mockResolvedValue(entry);
    const { updateJournalEntryAction } = await import("@/features/reflection/actions");

    // When: a caller sends a patch that includes a new date alongside other fields
    await updateJournalEntryAction("journal_2", { date: "2099-12-31", title: "Edited", mood: "good" });

    // Then: only the editable fields are forwarded to the repository — dateKey must not appear
    expect(mocks.updateJournalEntry).toHaveBeenCalledWith("user_1", "journal_2", { title: "Edited", mood: "good" });
    const repoCall = mocks.updateJournalEntry.mock.calls.at(-1);
    expect(repoCall?.[2]).not.toHaveProperty("dateKey");
  });

  it("persists identity, preferences, lessons, and formation verdicts through user-scoped repositories", async () => {
    mocks.saveIdentity.mockResolvedValue(testIdentity());
    mocks.savePreferences.mockResolvedValue(testPreferences({ lessonMode: "random" }));
    mocks.markLessonComplete.mockResolvedValue([1, 2, 3]);
    mocks.saveFormationVerdictRecord.mockResolvedValue(testFormationVerdict());
    const { saveFormationVerdictAction } = await import("@/features/habits/actions");
    const { markLessonReadAction, saveIdentityAction } = await import("@/features/reflection/actions");
    const { savePreferencesAction } = await import("@/features/settings/actions");

    await expect(saveIdentityAction(testIdentity({ statement: "I show up" }))).resolves.toMatchObject({ statement: "I am someone who keeps promises to myself." });
    await expect(savePreferencesAction({ lessonMode: "random" })).resolves.toMatchObject({ lessonMode: "random" });
    await expect(markLessonReadAction(3)).resolves.toEqual([1, 2, 3]);
    await expect(saveFormationVerdictAction(testFormationVerdict())).resolves.toMatchObject({ habitId: "habit_1" });

    expect(mocks.saveIdentity).toHaveBeenCalledWith("user_1", expect.objectContaining({ statement: "I show up" }));
    expect(mocks.savePreferences).toHaveBeenCalledWith("user_1", { lessonMode: "random" });
    expect(mocks.markLessonComplete).toHaveBeenCalledWith("user_1", 3);
    expect(mocks.saveFormationVerdictRecord).toHaveBeenCalledWith("user_1", expect.objectContaining({ habitId: "habit_1" }));
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/lessons");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/hall-of-fame");
  });

  it("does not revalidate when repository validation fails", async () => {
    mocks.createHabit.mockRejectedValue(new ZodError([]));
    const { createHabitAction } = await import("@/features/habits/actions");

    await expect(createHabitAction({ name: "", identity: "reader" })).rejects.toBeInstanceOf(ZodError);

    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated actions before repository writes", async () => {
    mocks.requireUserId.mockRejectedValue(new Error("redirect:/login"));
    const { createHabitAction } = await import("@/features/habits/actions");
    const { markLessonReadAction } = await import("@/features/reflection/actions");

    await expect(createHabitAction({ name: "Read", identity: "reader" })).rejects.toThrow("redirect:/login");
    await expect(markLessonReadAction(1)).rejects.toThrow("redirect:/login");

    expect(mocks.createHabit).not.toHaveBeenCalled();
    expect(mocks.markLessonComplete).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  describe("stack validation in updateHabitAction", () => {
    /**
     * Stack validation now lives inside the repository's `updateHabit`. The
     * server action's responsibility is just to forward the call and let
     * StackError propagate. These tests cover the propagation contract —
     * the actual validation logic is covered by the repository tests.
     */
    it("propagates a self-link rejection from the repository", async () => {
      const { StackError } = await import("@/features/stacks");
      mocks.updateHabit.mockRejectedValue(
        new StackError("self_reference", "A habit cannot stack with itself."),
      );
      const { updateHabitAction } = await import("@/features/habits/actions");

      await expect(updateHabitAction("habit_a", { stackNextId: "habit_a" })).rejects.toThrow(
        /cannot stack with itself/i,
      );
    });

    it("propagates an exclusivity rejection from the repository", async () => {
      const { StackError } = await import("@/features/stacks");
      mocks.updateHabit.mockRejectedValue(
        new StackError("target_in_other_stack", "That habit is already part of another stack."),
      );
      const { updateHabitAction } = await import("@/features/habits/actions");

      await expect(updateHabitAction("habit_a", { stackNextId: "habit_c" })).rejects.toThrow(
        /already part of another stack/i,
      );
    });

    it("propagates a cycle rejection from the repository", async () => {
      const { StackError } = await import("@/features/stacks");
      mocks.updateHabit.mockRejectedValue(
        new StackError("circular_stack", "Linking these habits would create a circular stack."),
      );
      const { updateHabitAction } = await import("@/features/habits/actions");

      await expect(updateHabitAction("habit_c", { stackNextId: "habit_a" })).rejects.toThrow(
        /circular stack/i,
      );
    });

    it("allows valid stack links to reach the repository", async () => {
      mocks.updateHabit.mockResolvedValue(testHabit({ id: "habit_a" }));
      const { updateHabitAction } = await import("@/features/habits/actions");

      await expect(updateHabitAction("habit_a", { stackNextId: "habit_b" })).resolves.toBeDefined();
      expect(mocks.updateHabit).toHaveBeenCalledWith(
        "user_1",
        "habit_a",
        expect.objectContaining({ stackNextId: "habit_b" }),
      );
    });
  });
});
