import "server-only";

/**
 * Pet care repository — care actions (drink, rest, ...) and supply flights.
 *
 * The server is the only judge of the daily rules:
 *   - each action has a per-pet, per-day allowance (PetCareLog rows);
 *   - Drink, Clean and Play spend the current world's finite supplies (WorldDay);
 *   - one earned supply flight per day adds a fresh pool; other flights are
 *     scenery only, so travel can never refill supplies.
 * Every write runs in a transaction behind a per-user advisory lock, so two
 * taps (or two tabs) can't both spend the last water or the last allowance.
 */

import { db as defaultDb } from "@/lib/db/client";
import { validateDatabaseUrl } from "@/lib/db/config";
import { logger, redactUserId } from "@/lib/logger";
import type { Pet } from "@/lib/types";

import {
  WORLD_POOL,
  WORLD_RESOURCES,
  advanceCare,
  applyCare,
  careAction,
  emptyCareDay,
  flightEligibility,
  normalizeCare,
  simulateLife,
  usesLeft,
  type CareActionId,
  type CareDayStatus,
} from "../model/care";
import { tuningFor } from "../model/simulation";
import { careFromRow, persistDeathIfNeeded, toPet, vitalsFromRow, type DbClient, type PetRow, type Tx } from "./pet-mapper";

const log = logger.child({ module: "repo.pets.care" });

export type CareResult =
  | { ok: true; pet: Pet; status: CareDayStatus }
  | { ok: false; reason: "not_found" | "dead" | "limit" | "depleted" | "full" | "duplicate" | "stale_day"; pet?: Pet; status?: CareDayStatus };

export type FlightResult =
  | { granted: true; status: CareDayStatus }
  | { granted: false; reason: "used" | "not_earned" | "stale_day"; status: CareDayStatus };

/** Serialise care writes per user for the rest of the transaction. */
async function lockUserCare(tx: Tx, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pet-care:${userId}`}))`;
}

/** The current (highest-slot) world row for a day, if any. */
function currentWorld(tx: Tx, userId: string, dayKey: string) {
  return tx.worldDay.findFirst({ where: { userId, dayKey }, orderBy: { slot: "desc" } });
}

/**
 * A write for an older day than one already used is refused: the browser's
 * day may lag by a time zone, but it must not hop back to yesterday's fresh
 * allowances after today's have started.
 */
async function isStaleDay(tx: Tx, userId: string, dayKey: string): Promise<boolean> {
  return (await tx.worldDay.count({ where: { userId, dayKey: { gt: dayKey } } })) > 0;
}

/** Care status for one day: supplies, flights, habits done and per-pet usage. */
export async function getCareDay(userId: string, dayKey: string, db: Tx = defaultDb): Promise<CareDayStatus> {
  const [world, habitsDone, groups] = await Promise.all([
    currentWorld(db, userId, dayKey),
    db.habitCheckIn.count({ where: { userId, dateKey: dayKey, done: true } }),
    db.petCareLog.groupBy({ by: ["petId", "action"], _count: { _all: true }, where: { userId, dayKey } }),
  ]);
  const status = emptyCareDay();
  if (world) {
    status.pool = { water: world.water, soap: world.soap, toys: world.toys };
    status.flightsUsed = world.slot;
  }
  status.habitsDone = habitsDone;
  for (const group of groups) {
    (status.usage[group.petId] ??= {})[group.action] = group._count._all;
  }
  return status;
}

/** Care status for every day the user's "today" could be; the browser picks its own. */
export async function getCareStatusByDay(
  userId: string,
  dayKeys: readonly string[],
  db: DbClient = defaultDb,
): Promise<Record<string, CareDayStatus>> {
  validateDatabaseUrl();
  const days = await Promise.all(dayKeys.map(async (day) => [day, await getCareDay(userId, day, db)] as const));
  return Object.fromEntries(days);
}

/** Do one care action for a pet. See the module comment for the rules. */
export async function carePet(
  userId: string,
  petId: string,
  action: CareActionId,
  requestId: string,
  dayKey: string,
  now: number,
  db: DbClient = defaultDb,
): Promise<CareResult> {
  log.info("Caring for pet", { event: "repo.pets.care", userId: redactUserId(userId), petId, action });
  validateDatabaseUrl();
  const spec = careAction(action);

  return db.$transaction(async (tx) => {
    await lockUserCare(tx, userId);

    // A retried request (double tap, network retry) changes nothing.
    if (await tx.petCareLog.findUnique({ where: { userId_requestId: { userId, requestId } } })) {
      return { ok: false, reason: "duplicate", status: await getCareDay(userId, dayKey, tx) };
    }

    const row = (await tx.pet.findFirst({ where: { id: petId, userId } })) as PetRow | null;
    if (!row) return { ok: false, reason: "not_found" };

    const resolved = await persistDeathIfNeeded(row, now, tx);
    if (!resolved.isAlive) return { ok: false, reason: "dead", pet: toPet(resolved) };

    if (await isStaleDay(tx, userId, dayKey)) return { ok: false, reason: "stale_day", pet: toPet(resolved) };

    const status = await getCareDay(userId, dayKey, tx);
    if (usesLeft(status, petId, action) <= 0) return { ok: false, reason: "limit", pet: toPet(resolved), status };

    const care = careFromRow(resolved) ?? { values: normalizeCare(null), simAt: now };
    const current = advanceCare(care.values, care.simAt, now);
    const cared = applyCare(current, action);
    if (!cared) return { ok: false, reason: "full", pet: toPet(resolved), status };

    const resource = spec.resource;
    if (resource && status.pool[resource] <= 0) return { ok: false, reason: "depleted", pet: toPet(resolved), status };

    // Make sure today's first world exists, then spend from the current one.
    let world = await currentWorld(tx, userId, dayKey);
    world ??= await tx.worldDay.create({ data: { userId, dayKey, slot: 0, ...WORLD_POOL } });
    if (resource) {
      world = await tx.worldDay.update({ where: { id: world.id }, data: { [resource]: { decrement: 1 } } });
    }

    // Checkpoint vitals (with any neglect so far) and care at the same moment.
    const vitals = simulateLife(vitalsFromRow(resolved), care, tuningFor(resolved.temperament), now);
    const updated = (await tx.pet.update({
      where: { id: petId },
      data: { care: cared, careSimAt: new Date(now), satiety: vitals.satiety, health: vitals.health, lastSimAt: new Date(now) },
    })) as PetRow;
    await tx.petCareLog.create({ data: { userId, petId, dayKey, action, requestId } });

    const usage = { ...status.usage, [petId]: { ...status.usage[petId], [action]: (status.usage[petId]?.[action] ?? 0) + 1 } };
    const pool = { water: world.water, soap: world.soap, toys: world.toys };
    return { ok: true, pet: toPet(updated), status: { ...status, pool, usage } };
  });
}

/**
 * Take today's supply flight. When earned and unused it adds a fresh pool on
 * top of what is left; otherwise nothing changes and the flight is scenery only.
 */
export async function flyWorld(userId: string, dayKey: string, db: DbClient = defaultDb): Promise<FlightResult> {
  log.info("Flying to a new world", { event: "repo.pets.fly", userId: redactUserId(userId) });
  validateDatabaseUrl();

  return db.$transaction(async (tx) => {
    await lockUserCare(tx, userId);
    const status = await getCareDay(userId, dayKey, tx);
    if (await isStaleDay(tx, userId, dayKey)) return { granted: false, reason: "stale_day", status };

    const eligibility = flightEligibility(status);
    if (!eligibility.eligible) return { granted: false, reason: eligibility.reason, status };

    const slot = status.flightsUsed + 1;
    const pool = Object.fromEntries(WORLD_RESOURCES.map((r) => [r, status.pool[r] + WORLD_POOL[r]])) as CareDayStatus["pool"];
    // Slot 0 records the first world so the flight count survives reloads.
    if (!(await currentWorld(tx, userId, dayKey))) {
      await tx.worldDay.create({ data: { userId, dayKey, slot: 0, ...status.pool } });
    }
    await tx.worldDay.create({ data: { userId, dayKey, slot, ...pool } });
    return { granted: true, status: { ...status, pool, flightsUsed: slot } };
  });
}
