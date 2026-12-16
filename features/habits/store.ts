"use client";

/**
 * Habits slice of the client store: the habit list (with check-ins and
 * notes) and formation verdicts, plus their optimistic mutations. Composed
 * into the app-wide `StoreState` by `useStore` in `lib/store`.
 *
 * Every write goes through the shared `optimistic()` helper so rollback,
 * logging and toasts behave the same as in the other slices.
 */

import { type Dispatch, type SetStateAction, useCallback, useMemo, useRef, useState } from "react";

import { todayKey } from "@/lib/helpers";
import { clientLogger } from "@/lib/logger-client";
import { changedFields, optimistic, type ShowToast } from "@/lib/store/optimistic";
import type { FormationVerdict, Habit, HabitDraft, StoreSnapshot, StoreState } from "@/lib/types";

import { createHabitAction, deleteHabitAction, saveFormationVerdictAction, updateHabitAction } from "./actions";
import { MAX_ACTIVE_HABITS } from "./model/habit-cap";
import { normalizeDraft } from "./model/habit-draft";
import { useCheckInMutations } from "./store-check-ins";

const BUSY_TOAST_SUB = "The server is busy. Please try again in a moment.";
export type HabitsSlice = Pick<
  StoreState,
  | "habits"
  | "toggleHabit"
  | "logCheckIn"
  | "addHabit"
  | "updateHabit"
  | "deleteHabit"
  | "formationVerdicts"
  | "saveFormationVerdict"
> & {
  /** Full React setter (accepts an updater) so the stacks slice can patch habits. */
  setHabits: Dispatch<SetStateAction<Habit[]>>;
};

export function useHabitsSlice(
  snapshot: Pick<StoreSnapshot, "habits" | "formationVerdicts">,
  showToast: ShowToast,
  /** Called after a habit made from a todo is saved, so the todos list can drop it. */
  onTodoPromoted?: (todoId: string) => void,
): HabitsSlice {
  const [habits, setHabits] = useState<Habit[]>(snapshot.habits);
  const [formationVerdicts, setFormationVerdicts] = useState<FormationVerdict[]>(snapshot.formationVerdicts);
  const updateHabitVersion = useRef(0);
  const { toggleHabit, logCheckIn } = useCheckInMutations(setHabits, showToast);

  const addHabit = useCallback((draft: HabitDraft, fromTodoId?: string) => {
    const tempId = `pending-${Date.now()}`;
    setHabits((currentHabits) => [
      ...currentHabits,
      {
        ...normalizeDraft(draft),
        id: tempId,
        history: {},
        notes: [],
        createdAt: todayKey(),
      },
    ]);

    clientLogger.info("Creating habit", {
      event: "store.habit.create",
      habitId: tempId,
      schedule: draft.schedule ?? "Daily",
      time: draft.time ?? "Morning",
      hasStackTarget: Boolean(draft.stackNextId),
      hasContract: Boolean(draft.contract?.trim()),
    });

    void optimistic({
      action: () => (fromTodoId ? createHabitAction(draft, fromTodoId) : createHabitAction(draft)),
      isRefused: (result) => !result.ok,
      onRefused: (result) => {
        if (result.ok) {
          return;
        }
        // The server refused the create (e.g. the active-habit cap was hit —
        // possibly a race across browser tabs). Roll back the optimistic add
        // by removing exactly the pending row we inserted, then explain why
        // via a Toast instead of silently swallowing the failure.
        clientLogger.warn("Habit creation refused", {
          event: "store.habit.create_refused",
          habitId: tempId,
          reason: result.reason,
        });
        setHabits((currentHabits) => currentHabits.filter((habit) => habit.id !== tempId));
        if (result.reason === "cap") {
          showToast(
            "Couldn't create habit",
            `You can have at most ${MAX_ACTIVE_HABITS} active habits. Induct one into the Hall of Fame or archive one to free a slot.`,
          );
        } else if (result.reason === "busy") {
          showToast("Couldn't create habit", BUSY_TOAST_SUB);
        }
      },
      onSuccess: (result) => {
        if (!result.ok) {
          return;
        }
        setHabits((currentHabits) =>
          currentHabits.map((habit) => (habit.id === tempId ? result.habit : habit)),
        );
        // The server deleted the source todo; mirror that in the client list.
        // If the server could not delete it, the todo still exists, so keep it.
        if (fromTodoId && result.promotedTodoRemoved !== false) onTodoPromoted?.(fromTodoId);
      },
      failure: {
        log: "Habit creation failed",
        event: "store.habit.create_failed",
        context: { habitId: tempId },
      },
    });
  }, [showToast, onTodoPromoted]);

  const updateHabit = useCallback((id: string, patch: Partial<Habit>) => {
    const version = ++updateHabitVersion.current;
    let preSnapshot: Habit | null = null;

    void optimistic({
      apply: () => {
        setHabits((currentHabits) => {
          preSnapshot = currentHabits.find((habit) => habit.id === id) ?? null;
          return currentHabits.map((habit) => (habit.id === id ? { ...habit, ...patch } : habit));
        });

        clientLogger.info("Updating habit", {
          event: "store.habit.update",
          habitId: id,
          fields: changedFields(patch),
        });

        // Roll back the optimistic patch so the UI matches the server.
        return () => {
          if (version === updateHabitVersion.current && preSnapshot) {
            const snapshotHabit = preSnapshot;
            setHabits((currentHabits) =>
              currentHabits.map((habit) => (habit.id === id ? snapshotHabit : habit)),
            );
          }
        };
      },
      action: () => updateHabitAction(id, patch),
      onSuccess: (saved) => {
        if (!saved || version !== updateHabitVersion.current) {
          return;
        }
        setHabits((currentHabits) =>
          currentHabits.map((habit) => (habit.id === id ? { ...habit, ...saved, ...patch } : habit)),
        );
      },
      failure: {
        log: "Habit update rolled back",
        event: "store.habit.update_failed",
        context: { habitId: id, fields: changedFields(patch) },
        toast: "Couldn't update habit",
      },
      showToast,
    });
  }, [showToast]);

  const deleteHabit = useCallback((id: string) => {
    setHabits((currentHabits) => currentHabits.filter((habit) => habit.id !== id));
    clientLogger.info("Deleting habit", {
      event: "store.habit.delete",
      habitId: id,
    });
    void optimistic({
      action: () => Promise.resolve(deleteHabitAction(id)),
      failure: {
        log: "Habit deletion failed",
        event: "store.habit.delete_failed",
        context: { habitId: id },
      },
    });
  }, []);

  const saveFormationVerdict = useCallback((verdict: FormationVerdict) => {
    let previous: FormationVerdict | undefined;
    clientLogger.info("Saving formation verdict", {
      event: "store.formation.save",
      habitId: verdict.habitId,
      formed: verdict.formed,
      score: verdict.score,
    });
    void optimistic({
      apply: () => {
        setFormationVerdicts((current) => {
          previous = current.find((item) => item.habitId === verdict.habitId);
          return [...current.filter((item) => item.habitId !== verdict.habitId), verdict];
        });
        // Restore only this habit's entry so verdicts saved for other habits
        // while this request was in flight survive the rollback.
        return () =>
          setFormationVerdicts((current) => [
            ...current.filter((item) => item.habitId !== verdict.habitId),
            ...(previous ? [previous] : []),
          ]);
      },
      action: () => saveFormationVerdictAction(verdict),
      // Re-reviewing an inducted habit as "keep practicing" reactivates it, which
      // the server refuses when all active slots are taken.
      isRefused: (saved) => Boolean(saved && "ok" in saved),
      onRefused: (saved) => {
        const reason = saved && "ok" in saved ? saved.reason : "cap";
        clientLogger.warn("Formation verdict refused", {
          event: "store.formation.save_refused",
          habitId: verdict.habitId,
          reason,
        });
        if (reason === "busy") {
          showToast("Couldn't save verdict", BUSY_TOAST_SUB);
          return;
        }
        showToast(
          "Couldn't move habit back to practice",
          `You already have ${MAX_ACTIVE_HABITS} active habits. Archive or induct one to free a slot.`,
        );
      },
      onSuccess: (saved) => {
        if (!saved || "ok" in saved) {
          return;
        }
        setFormationVerdicts((current) => [
          ...current.filter((item) => item.habitId !== saved.habitId),
          saved,
        ]);
      },
      failure: {
        log: "Formation verdict save failed",
        event: "store.formation.save_failed",
        context: { habitId: verdict.habitId },
      },
    });
  }, [showToast]);

  return useMemo(
    () => ({
      habits,
      setHabits,
      toggleHabit,
      logCheckIn,
      addHabit,
      updateHabit,
      deleteHabit,
      formationVerdicts,
      saveFormationVerdict,
    }),
    [habits, toggleHabit, logCheckIn, addHabit, updateHabit, deleteHabit, formationVerdicts, saveFormationVerdict],
  );
}
