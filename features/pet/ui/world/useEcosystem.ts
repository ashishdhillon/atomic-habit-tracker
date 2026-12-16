"use client";

import { useEffect, useMemo, useState } from "react";

import { createEcosystem, mulberry32, stepEcosystem, syncHunger, type EcosystemState, type PetView, type World } from "../..";

/** How often the simulation advances, in milliseconds. */
const TICK_MS = 250;

/** A pet's real fullness on the world's 0..100 need scale (whole percent, like the Fullness bar). */
const hungerOf = (pet: PetView) => Math.round(pet.satietyRatio * 100);

/**
 * Runs the client-side pet ecosystem for one world. The simulation restarts
 * whenever the party flies to a new world or the set of living pets changes.
 */
export function useEcosystem(world: World, pets: readonly PetView[], reduceMotion: boolean | null): EcosystemState {
  const petKey = pets.map((p) => p.id).join(",");
  const initial = useMemo(
    () => createEcosystem(world, pets.map((p) => ({ id: p.id, name: p.name, seed: p.genome.seed, hunger: hungerOf(p) }))),
    // petKey captures the identity of the pets; names/seeds never change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [world, petKey],
  );
  const [state, setState] = useState(initial);
  const [source, setSource] = useState(initial);
  // Reset during render when the world/pets change (React's recommended pattern).
  if (source !== initial) {
    setSource(initial);
    setState(initial);
  }
  // Keep world hunger equal to each pet's real fullness (feeds and decay). The
  // tick never touches hunger, so a tick racing a feed cannot overwrite it.
  const hungerKey = pets.map((p) => `${p.id}:${hungerOf(p)}`).join(",");
  const [syncedKey, setSyncedKey] = useState(hungerKey);
  if (syncedKey !== hungerKey) {
    setSyncedKey(hungerKey);
    const hungerById = new Map(pets.map((p) => [p.id, hungerOf(p)]));
    setState((s) => syncHunger(s, hungerById));
  }

  useEffect(() => {
    if (reduceMotion) return;
    const rng = mulberry32(world.seed ^ 0x5eed);
    const id = window.setInterval(() => setState((s) => stepEcosystem(s, TICK_MS / 1000, rng)), TICK_MS);
    return () => window.clearInterval(id);
  }, [initial, world.seed, reduceMotion]);

  return state;
}
