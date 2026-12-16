/**
 * care.ts — the seven persisted care needs beside hunger, the actions that
 * restore them, the finite world supplies those actions draw on, and the
 * neglect rule that slowly costs health.
 *
 * Pure: no clocks or I/O. The server (source of truth) and the client
 * (optimistic UI) run the same maths.
 *
 * Neglect without extra state: care values are stored *unclamped below zero*
 * (down to CARE_FLOOR), so how far a value has fallen tells us how long it has
 * been low. A need is neglected once it has spent a full day below
 * NEGLECT_THRESHOLD, i.e. once its value is below `threshold - ratePerDay`.
 */

import type { NeedId } from "./personality";
import { simulatePet, type PetVitals, type SimTuning } from "./simulation";

export type CareNeed = Exclude<NeedId, "hunger">;
export type CareValues = Record<CareNeed, number>;
export type CareActionId = "drink" | "rest" | "potty" | "clean" | "play" | "talk" | "cuddle";
export type WorldResource = "water" | "soap" | "toys";
export type WorldPool = Record<WorldResource, number>;

export const CARE_NEEDS: readonly CareNeed[] = ["thirst", "energy", "fun", "social", "bladder", "love", "hygiene"];

export const CARE_MAX = 100;
export const CARE_INITIAL = 80;
/** Lowest stored value; ~4+ days below zero is as "neglected" as it gets. */
export const CARE_FLOOR = -400;
export const NEGLECT_THRESHOLD = 20;
/** Health lost per day per neglected need, at resilience 1. */
export const NEGLECT_DRAIN_PER_DAY = 5;
/** At or above this a need is "full" and its action is refused (no waste). */
export const CARE_FULL_AT = 95;

/** Care points lost per day. */
export const CARE_DECAY_PER_DAY: CareValues = {
  thirst: 30,
  energy: 25,
  fun: 25,
  social: 20,
  bladder: 30,
  love: 15,
  hygiene: 15,
};

export interface CareAction {
  id: CareActionId;
  label: string;
  need: CareNeed;
  amount: number;
  resource: WorldResource | null;
  dailyLimit: number;
}

export const CARE_ACTIONS: readonly CareAction[] = [
  { id: "drink", label: "Drink", need: "thirst", amount: 40, resource: "water", dailyLimit: 3 },
  { id: "rest", label: "Rest", need: "energy", amount: 40, resource: null, dailyLimit: 3 },
  { id: "potty", label: "Potty", need: "bladder", amount: 60, resource: null, dailyLimit: 3 },
  { id: "clean", label: "Clean", need: "hygiene", amount: 40, resource: "soap", dailyLimit: 3 },
  { id: "play", label: "Play", need: "fun", amount: 40, resource: "toys", dailyLimit: 3 },
  { id: "talk", label: "Talk", need: "social", amount: 30, resource: null, dailyLimit: 5 },
  { id: "cuddle", label: "Cuddle", need: "love", amount: 30, resource: null, dailyLimit: 5 },
];

export const CARE_ACTION_IDS = CARE_ACTIONS.map((a) => a.id) as [CareActionId, ...CareActionId[]];

export function careAction(id: CareActionId): CareAction {
  return CARE_ACTIONS.find((a) => a.id === id)!;
}

export function actionForNeed(need: CareNeed): CareAction {
  return CARE_ACTIONS.find((a) => a.need === need)!;
}

/** Supplies a world grants for one day (and once more after an eligible flight). */
export const WORLD_POOL: WorldPool = { water: 6, soap: 3, toys: 4 };
export const WORLD_RESOURCES: readonly WorldResource[] = ["water", "soap", "toys"];
/** Resource-granting flights per day. */
export const DAILY_SUPPLY_FLIGHTS = 1;

/** Plain-language guidance per need, including hunger (which uses Feed). */
export const NEED_GUIDANCE: Record<NeedId, string> = {
  hunger: "Fullness drops over the day. Feed with food earned from habits, journalling and todos.",
  thirst: "Thirst drops fastest. Use Drink; each drink spends 1 water from this world.",
  energy: "Energy drops with activity. Use Rest; it is free.",
  fun: "Fun drops when bored. Use Play; each play spends 1 toy from this world.",
  social: "Social drops when alone. Use Talk; it is free.",
  bladder: "Bladder fills up over time. Use Potty; it is free.",
  love: "Love drops slowly. Use Cuddle; it is free.",
  hygiene: "Hygiene drops slowly. Use Clean; each clean spends 1 soap from this world.",
};

export const initialCare = (): CareValues => ({
  thirst: CARE_INITIAL,
  energy: CARE_INITIAL,
  fun: CARE_INITIAL,
  social: CARE_INITIAL,
  bladder: CARE_INITIAL,
  love: CARE_INITIAL,
  hygiene: CARE_INITIAL,
});

const DAY_MS = 86_400_000;
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** Read stored care defensively: missing or bad numbers fall back to the initial value. */
export function normalizeCare(raw: unknown): CareValues {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const care = initialCare();
  for (const need of CARE_NEEDS) {
    const value = source[need];
    if (typeof value === "number" && Number.isFinite(value)) care[need] = clamp(value, CARE_FLOOR, CARE_MAX);
  }
  return care;
}

/** Decay care values from `from` to `now` (never backwards). */
export function advanceCare(care: CareValues, from: number, now: number): CareValues {
  const days = Math.max(0, now - from) / DAY_MS;
  const next = { ...care };
  for (const need of CARE_NEEDS) next[need] = clamp(care[need] - CARE_DECAY_PER_DAY[need] * days, CARE_FLOOR, CARE_MAX);
  return next;
}

/** A value shown to the player (0..100). */
export const displayCare = (value: number) => Math.round(clamp(value, 0, CARE_MAX));

/** A need is neglected once it has been below the threshold for a full day. */
export function isNeglected(need: CareNeed, value: number): boolean {
  return value < NEGLECT_THRESHOLD - CARE_DECAY_PER_DAY[need];
}

/** When each need's neglect starts (epoch ms), from care values checkpointed at `careSimAt`. */
function neglectStarts(care: CareValues, careSimAt: number): number[] {
  return CARE_NEEDS.map((need) => {
    const rate = CARE_DECAY_PER_DAY[need];
    const daysUntil = (care[need] - (NEGLECT_THRESHOLD - rate)) / rate;
    return careSimAt + Math.max(0, daysUntil) * DAY_MS;
  });
}

export interface CareState {
  values: CareValues;
  /** Epoch ms the values are exact at. No neglect is counted before this. */
  simAt: number;
}

/** Stored care (`{ care, careSimAt }` as serialised on a pet) as a `CareState`, if any. */
export function careStateOf(pet: { care?: Record<string, number>; careSimAt?: string }): CareState | undefined {
  if (!pet.care || !pet.careSimAt) return undefined;
  const simAt = Date.parse(pet.careSimAt);
  return Number.isFinite(simAt) ? { values: normalizeCare(pet.care), simAt } : undefined;
}

/**
 * Advance vitals to `now` including neglect: the interval is split wherever a
 * need becomes neglected, and each piece is simulated with the matching extra
 * health drain. Without care state this is exactly `simulatePet`.
 */
export function simulateLife(vitals: PetVitals, care: CareState | undefined, tuning: SimTuning, now: number): PetVitals {
  if (!care || !vitals.isAlive || now <= vitals.lastSimAt) return simulatePet(vitals, tuning, now);
  const starts = neglectStarts(care.values, care.simAt);
  const boundaries = [...new Set(starts.filter((t) => t > vitals.lastSimAt && t < now))].sort((a, b) => a - b);
  let current = vitals;
  for (const end of [...boundaries, now]) {
    const segmentStart = current.lastSimAt;
    const neglected = starts.filter((t) => t <= segmentStart).length;
    current = simulatePet(current, tuning, end, (neglected * NEGLECT_DRAIN_PER_DAY) / tuning.resilience);
    if (!current.isAlive) break;
  }
  return current;
}

/** Apply a care action to already-advanced values. Returns null when the need is full. */
export function applyCare(care: CareValues, action: CareActionId): CareValues | null {
  const { need, amount } = careAction(action);
  if (care[need] >= CARE_FULL_AT) return null;
  return { ...care, [need]: clamp(Math.max(care[need], 0) + amount, 0, CARE_MAX) };
}

/** Care state for one user day (same shape as `PetCareDay` in lib/types). */
export interface CareDayStatus {
  pool: WorldPool;
  /** Supply flights already taken today. */
  flightsUsed: number;
  /** Habits completed today (one unlocks a supply flight). */
  habitsDone: number;
  /** petId -> action id -> uses today. */
  usage: Record<string, Record<string, number>>;
}

export const emptyCareDay = (): CareDayStatus => ({ pool: { ...WORLD_POOL }, flightsUsed: 0, habitsDone: 0, usage: {} });

export function usesLeft(status: CareDayStatus, petId: string, action: CareActionId): number {
  return Math.max(0, careAction(action).dailyLimit - (status.usage[petId]?.[action] ?? 0));
}

/** Share of the current world's supplies already spent (0..1). */
export function poolSpentRatio(pool: WorldPool): number {
  const total = WORLD_RESOURCES.reduce((sum, r) => sum + WORLD_POOL[r], 0);
  const left = WORLD_RESOURCES.reduce((sum, r) => sum + clamp(pool[r], 0, WORLD_POOL[r]), 0);
  return (total - left) / total;
}

export type FlightEligibility = { eligible: true } | { eligible: false; reason: "used" | "not_earned" };

/**
 * A flight brings fresh supplies once a day, and only when it is earned: most
 * of this world's supplies are spent, or a habit was completed today. Other
 * flights only change the scenery, so travel can never refill supplies.
 */
export function flightEligibility(status: Pick<CareDayStatus, "pool" | "flightsUsed" | "habitsDone">): FlightEligibility {
  if (status.flightsUsed >= DAILY_SUPPLY_FLIGHTS) return { eligible: false, reason: "used" };
  if (poolSpentRatio(status.pool) >= 0.8 || status.habitsDone >= 1) return { eligible: true };
  return { eligible: false, reason: "not_earned" };
}
