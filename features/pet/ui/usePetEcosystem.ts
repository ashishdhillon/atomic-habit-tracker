"use client";

import { useMemo } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import { todayKey } from "@/lib/helpers";
import { useNow } from "@/lib/hooks/useNow";
import type { CheckIn, Pet } from "@/lib/types";

import { buildPetView, careStateOf, earnedFoodFrom, MAX_ALIVE_PETS, reviewFoodDayKey, type PetRecord, type PetView, type TemperamentId } from "..";

/**
 * Convert a serialised store `Pet` (ISO-string timestamps) into the engine's
 * `PetRecord` (epoch-ms vitals) so it can be simulated and rendered. Done on the
 * client each tick; the engine re-derives sprite/mood deterministically.
 */
function toRecord(pet: Pet): PetRecord {
  return {
    id: pet.id,
    name: pet.name,
    genome: { seed: pet.seed, temperament: pet.temperament as TemperamentId },
    totalFeeds: pet.totalFeeds,
    vitals: {
      satiety: pet.satiety,
      health: pet.health,
      lastSimAt: Date.parse(pet.lastSimAt),
      lastFedAt: Date.parse(pet.lastFedAt),
      bornAt: Date.parse(pet.bornAt),
      isAlive: pet.isAlive,
      diedAt: pet.diedAt ? Date.parse(pet.diedAt) : null,
    },
    care: careStateOf(pet),
  };
}

/** A check-in counts as done when it's a bare `true` (legacy) or `{ done: true }`. */
function isDoneToday(entry: boolean | CheckIn | undefined): boolean {
  if (!entry) return false;
  return typeof entry === "boolean" ? entry : entry.done;
}

/** Does today's check-in carry a written journal note (an extra food source)? */
function hasJournalNote(entry: boolean | CheckIn | undefined): boolean {
  return typeof entry === "object" && entry !== null && Boolean(entry.journal && entry.journal.trim());
}


export interface PetEcosystemState {
  alive: PetView[];
  dead: PetView[];
  /** Food left in today's shared pool (earned minus already fed). */
  availableFood: number;
  /** How many more living pets the user may adopt. */
  remainingSlots: number;
}

/**
 * Derive the live ecosystem from the store: every pet simulated to "now", split
 * into living and passed-away, plus today's shared food pool. Food is earned
 * from real habit completions and reflection (journal entries, check-in notes,
 * weekly reviews first saved today, by UTC date) and spent by feeding.
 */
export function usePetEcosystem(): PetEcosystemState {
  const store = useStoreContext();
  const now = useNow();
  const hour = new Date(now).getHours();

  const views = useMemo(
    () => store.pets.map((pet) => buildPetView(toRecord(pet), { now, hour })),
    [store.pets, now, hour],
  );

  const today = todayKey();
  const earnedFood = earnedFoodFrom({
    habitsCompleted: store.habits.filter((habit) => isDoneToday(habit.history[today])).length,
    habitJournals: store.habits.filter((habit) => hasJournalNote(habit.history[today])).length,
    journalEntries: store.journal.filter((entry) => entry.date === today).length,
    // Same rule as the server: a review earns food only on the day it was first saved.
    weeklyReviews: store.weeklyReviews.filter((review) => reviewFoodDayKey(review.createdAt) === today).length,
    // Reopening clears completedOn, so a reopened todo stops counting straight away.
    todosCompleted: store.todos.filter((todo) => todo.status === "done" && todo.completedOn === today).length,
  });

  const alive = views.filter((view) => view.vitals.isAlive);
  return {
    alive,
    dead: views.filter((view) => !view.vitals.isAlive),
    availableFood: Math.max(0, earnedFood - store.petFeedsUsedToday),
    remainingSlots: Math.max(0, MAX_ALIVE_PETS - alive.length),
  };
}
