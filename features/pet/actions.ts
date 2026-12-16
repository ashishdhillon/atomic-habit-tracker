"use server";

/**
 * Pet server actions: adopt, feed, care for, bury and release pets, and fly for the signed-in
 * to a new world, for the signed-in user. Each validates its input with the pet contracts, logs the event,
 * writes through the pet repositories and refreshes the `/pet` page.
 */

import { revalidatePath } from "next/cache";

import { requireUserId } from "@/lib/auth/session";
import { logger, redactUserId } from "@/lib/logger";
import { userDayKey } from "@/lib/server/user-day";
import type { PetDraft } from "@/lib/types";

import { petAdoptSchema, petBurySchema, petCareSchema, petDeleteSchema, petFeedSchema } from "./contracts";
import {
  adoptPet,
  buryPet,
  carePet,
  deletePet,
  feedPet,
  flyWorld,
  type AdoptResult,
  type CareResult,
  type FeedResult,
  type FlightResult,
} from "./server";

const log = logger.child({ module: "actions.pets" });

/**
 * Adopt a brand-new pet from a chosen temperament. The repository seeds a unique
 * creature and enforces the ecosystem cap + monthly limit; we surface its result
 * (a discriminated union) so the store can show the exact reason an adoption was
 * refused — thrown error messages are stripped from server actions in production.
 */
export async function adoptPetAction(draft: PetDraft): Promise<AdoptResult> {
  const userId = await requireUserId();
  const input = petAdoptSchema.parse(draft);
  log.info("Adopting pet", { event: "pet.adopted", userId: redactUserId(userId), temperament: input.temperament });

  const result = await adoptPet(userId, input, Date.now());

  revalidatePath("/pet");
  return result;
}

/**
 * Feed a pet by `amount`, spending from today's shared food pool. Returns the
 * full result (including the clamped amount and whether the pet evolved) so the
 * UI can celebrate appropriately.
 *
 * `dateKey` is the browser's today (YYYY-MM-DD). Food earned from todos is
 * booked on the browser's day, so the feed is checked against the same day
 * (falling back to the server's day when the browser's is not believable).
 */
export async function feedPetAction(petId: string, amount: number, dateKey?: string): Promise<FeedResult> {
  const userId = await requireUserId();
  const input = petFeedSchema.parse({ petId, amount });
  log.info("Feeding pet", { event: "pet.fed", userId: redactUserId(userId), petId: input.petId, amount: input.amount });

  const result = await feedPet(userId, input.petId, input.amount, userDayKey(dateKey), Date.now());

  revalidatePath("/pet");
  return result;
}

/** Lay a (dead) pet to rest, removing it from the graveyard. */
export async function buryPetAction(petId: string): Promise<boolean> {
  const userId = await requireUserId();
  const input = petBurySchema.parse({ petId });
  log.info("Burying pet", { event: "pet.buried", userId: redactUserId(userId), petId: input.petId });

  const buried = await buryPet(userId, input.petId, Date.now());

  revalidatePath("/pet");
  return buried;
}

/** Release any pet (alive or dead) from the ecosystem at the user's request. */
export async function deletePetAction(petId: string): Promise<boolean> {
  const userId = await requireUserId();
  const input = petDeleteSchema.parse({ petId });
  log.info("Releasing pet", { event: "pet.released", userId: redactUserId(userId), petId: input.petId });

  const deleted = await deletePet(userId, input.petId);

  revalidatePath("/pet");
  return deleted;
}

/**
 * Do a care action (drink, rest, ...) for a pet on the browser's day. Limits,
 * supplies and idempotency are enforced by the repository; the reason code
 * survives to the browser (thrown messages are stripped in production).
 */
export async function carePetAction(petId: string, action: string, requestId: string, dateKey?: string): Promise<CareResult> {
  const userId = await requireUserId();
  const input = petCareSchema.parse({ petId, action, requestId });
  log.info("Caring for pet", { event: "pet.cared", userId: redactUserId(userId), petId: input.petId, action: input.action });

  const result = await carePet(userId, input.petId, input.action, input.requestId, userDayKey(dateKey), Date.now());

  revalidatePath("/pet");
  return result;
}

/** Ask for today's supply flight; refused flights are scenery only. */
export async function flyWorldAction(dateKey?: string): Promise<FlightResult> {
  const userId = await requireUserId();
  log.info("Flying to a new world", { event: "pet.flew", userId: redactUserId(userId) });

  const result = await flyWorld(userId, userDayKey(dateKey));

  revalidatePath("/pet");
  return result;
}
