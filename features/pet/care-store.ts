"use client";

/**
 * Care part of the pet slice: today's care status (supplies, flights, per-pet
 * usage) plus the optimistic `carePet` and `flyWorld` writes. The server stays
 * the judge of every limit; the client only predicts and rolls back.
 */

import { useCallback, useState, type Dispatch, type SetStateAction } from "react";

import { todayKey } from "@/lib/helpers";
import { clientLogger } from "@/lib/logger-client";
import { optimistic, type ShowToast } from "@/lib/store/optimistic";
import type { Pet, PetCareDay, StoreSnapshot } from "@/lib/types";

import { carePetAction, flyWorldAction } from "./actions";
import { CARE_ACTION_IDS, advanceCare, applyCare, careAction, careStateOf, emptyCareDay, normalizeCare, type CareActionId } from "./model/care";

const REFUSALS = {
  not_found: "We couldn't find that pet.",
  dead: "This pet has passed away.",
  limit: "That's all of this action for today. Allowances reset at midnight.",
  depleted: "This world has run out of that supply. Earn a supply flight to a new world.",
  full: "Your pet doesn't need that right now.",
  duplicate: "That was already done.",
  stale_day: "A new day has started. Reload to see today's allowances.",
} as const;

function newRequestId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

export function usePetCare(
  snapshot: Pick<StoreSnapshot, "petCareByDay">,
  setPets: Dispatch<SetStateAction<Pet[]>>,
  showToast: ShowToast,
) {
  const [petCareToday, setPetCareToday] = useState<PetCareDay>(() => snapshot.petCareByDay?.[todayKey()] ?? emptyCareDay());

  const carePet = useCallback(
    async (petId: string, actionId: string) => {
      if (!(CARE_ACTION_IDS as readonly string[]).includes(actionId)) return;
      const action = actionId as CareActionId;
      const spec = careAction(action);
      const nowMs = Date.now();
      let prevPets: Pet[] = [];
      let prevStatus: PetCareDay = emptyCareDay();

      await optimistic({
        apply: () => {
          setPets((current) => {
            prevPets = current;
            return current.map((pet) => {
              if (pet.id !== petId || !pet.isAlive) return pet;
              const state = careStateOf(pet) ?? { values: normalizeCare(null), simAt: nowMs };
              const cared = applyCare(advanceCare(state.values, state.simAt, nowMs), action);
              return cared ? { ...pet, care: cared, careSimAt: new Date(nowMs).toISOString() } : pet;
            });
          });
          setPetCareToday((current) => {
            prevStatus = current;
            const used = current.usage[petId]?.[action] ?? 0;
            const pool = spec.resource ? { ...current.pool, [spec.resource]: Math.max(0, current.pool[spec.resource] - 1) } : current.pool;
            return { ...current, pool, usage: { ...current.usage, [petId]: { ...current.usage[petId], [action]: used + 1 } } };
          });
          clientLogger.info("Caring for pet", { event: "store.pet.care", petId, action });
          return () => {
            setPets(prevPets);
            setPetCareToday(prevStatus);
          };
        },
        action: () => carePetAction(petId, action, newRequestId(), todayKey()),
        isRefused: (result) => !result.ok,
        onRefused: (result) => {
          if (result.ok) return;
          const pet = result.pet;
          if (pet) setPets(prevPets.map((p) => (p.id === petId ? pet : p)));
          if (result.status) setPetCareToday(result.status);
          clientLogger.warn("Pet care refused", { event: "store.pet.care_refused", reason: result.reason });
          if (result.reason !== "duplicate") showToast("Couldn't do that", REFUSALS[result.reason]);
        },
        onSuccess: (result) => {
          if (!result.ok) return;
          setPets((current) => current.map((p) => (p.id === petId ? result.pet : p)));
          setPetCareToday(result.status);
        },
        failure: { log: "Pet care failed", event: "store.pet.care_failed", context: { petId, action }, toast: "Couldn't do that" },
        showToast,
      });
    },
    [setPets, showToast],
  );

  const flyWorld = useCallback(async () => {
    await optimistic({
      action: () => flyWorldAction(todayKey()),
      isRefused: (result) => !result.granted,
      onRefused: (result) => {
        if (result.granted) return;
        setPetCareToday(result.status);
        const reasons = {
          used: "Today's supply flight is used. This world is just scenery.",
          not_earned: "Just sightseeing. Complete a habit or use most supplies to earn a supply flight.",
          stale_day: "A new day has started. Reload to see today's supplies.",
        } as const;
        showToast("New scenery", reasons[result.reason]);
      },
      onSuccess: (result) => {
        if (!result.granted) return;
        setPetCareToday(result.status);
        showToast("Supply flight!", "This world has fresh water, soap and toys.");
      },
      failure: { log: "World flight failed", event: "store.pet.fly_failed", toast: "Couldn't fly" },
      showToast,
    });
  }, [showToast]);

  return { petCareToday, carePet, flyWorld };
}
