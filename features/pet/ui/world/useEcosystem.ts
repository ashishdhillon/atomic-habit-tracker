"use client";

import { useEffect, useMemo, useState } from "react";

import {
  createEcosystem,
  mulberry32,
  stepEcosystem,
  syncEcosystemHunger,
  type EcosystemState,
  type PetView,
  type World,
} from "../..";

/** How often the simulation advances, in milliseconds. */
const TICK_MS = 250;

/**
 * Runs the client-side pet ecosystem for one world. The simulation restarts
 * whenever the party flies to a new world or the set of living pets changes,
 * and keeps each pet's hunger need in sync when fed from PetCard.
 */
export function useEcosystem(world: World, pets: readonly PetView[], reduceMotion: boolean | null): EcosystemState {
  const petKey = pets.map((p) => p.id).join(",");
  const feedKey = pets.map((p) => `${p.id}:${p.totalFeeds}`).join(",");
  const initial = useMemo(
    () =>
      createEcosystem(
        world,
        pets.map((p) => ({
          id: p.id,
          name: p.name,
          seed: p.genome.seed,
          satietyRatio: p.satietyRatio,
        })),
      ),
    // petKey captures the identity of the pets; names/seeds never change, and
    // feeding updates hunger via syncEcosystemHunger without resetting the world.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [world, petKey],
  );
  const [state, setState] = useState(initial);
  const [source, setSource] = useState(initial);
  const [syncedFeedKey, setSyncedFeedKey] = useState(feedKey);
  // Reset during render when the world/pets change (React's recommended pattern).
  if (source !== initial) {
    setSource(initial);
    setSyncedFeedKey(feedKey);
    setState(initial);
  } else if (syncedFeedKey !== feedKey) {
    setSyncedFeedKey(feedKey);
    setState((s) => syncEcosystemHunger(s, pets));
  }

  useEffect(() => {
    if (reduceMotion) return;
    const rng = mulberry32(world.seed ^ 0x5eed);
    const id = window.setInterval(() => setState((s) => stepEcosystem(s, TICK_MS / 1000, rng)), TICK_MS);
    return () => window.clearInterval(id);
  }, [initial, world.seed, reduceMotion]);

  return state;
}
