import { describe, it, expect } from "vitest";
import { renderHook } from "@testing-library/react";

import { buildPetView, generateWorld, type PetRecord } from "../../..";
import { useEcosystem } from "../useEcosystem";

function makeView(totalFeeds: number, satiety: number) {
  const now = Date.UTC(2026, 6, 1, 12, 0, 0);
  const record: PetRecord = {
    id: "pet-1",
    name: "Mochi",
    genome: { seed: 777, temperament: "curious" },
    totalFeeds,
    vitals: {
      satiety,
      health: 100,
      lastSimAt: now,
      lastFedAt: now,
      bornAt: now - 86_400_000,
      isAlive: true,
      diedAt: null,
    },
  };
  return buildPetView(record, { now, hour: 12 });
}

describe("useEcosystem hunger sync (#71)", () => {
  it("syncs world hunger when totalFeeds increases without resetting the simulation", () => {
    const world = generateWorld(99);
    const { result, rerender } = renderHook(
      ({ pets }) => useEcosystem(world, pets, true),
      { initialProps: { pets: [makeView(1, 40)] } },
    );
    const initialHunger = result.current.agents[0]?.needs.hunger;
    expect(initialHunger).toBe(Math.round(makeView(1, 40).satietyRatio * 100));

    const fed = makeView(2, 90);
    rerender({ pets: [fed] });
    expect(result.current.agents[0]?.needs.hunger).toBe(Math.round(fed.satietyRatio * 100));
  });
});
