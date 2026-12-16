import { describe, expect, it } from "vitest";

import { mulberry32 } from "../genome";
import { createEcosystem, scoreActions, stepEcosystem, syncHunger, NEEDS, SNACK_COOLDOWN_SECONDS, type EcosystemState } from "../ecosystem";
import { personalityFor, TRAIT_COUNT, TRAITS } from "../personality";
import { generateWorld } from "../world";

const world = generateWorld(7, "meadow");
const pets = [
  { id: "a", name: "Ada", seed: 11 },
  { id: "b", name: "Bo", seed: 22 },
];

function run(state: EcosystemState, seconds: number, seed = 1) {
  const rng = mulberry32(seed);
  let s = state;
  for (let t = 0; t < seconds * 4; t += 1) s = stepEcosystem(s, 0.25, rng);
  return s;
}

describe("personalityFor", () => {
  it("gives every pet a repeatable set of non-conflicting traits and one ambition", () => {
    // Given many pet seeds
    for (let seed = 1; seed < 200; seed += 1) {
      // When we derive the personality twice
      const p = personalityFor(seed);
      // Then it is deterministic, has the right size and no opposites
      expect(personalityFor(seed)).toEqual(p);
      expect(p.traits.length).toBe(TRAIT_COUNT);
      for (const t of p.traits) expect(p.traits.some((o) => o.id === t.opposite)).toBe(false);
      expect(p.ambition.target).toBeGreaterThan(0);
    }
  });

  it("produces varied personalities across pets", () => {
    const ids = new Set(Array.from({ length: 50 }, (_, i) => personalityFor(i).traits.map((t) => t.id).join()));
    expect(ids.size).toBeGreaterThan(10);
    expect(TRAITS.length).toBeGreaterThanOrEqual(10);
  });
});

describe("ecosystem", () => {
  it("creates one agent per pet with every need populated", () => {
    const eco = createEcosystem(world, pets);
    expect(eco.agents.map((a) => a.id)).toEqual(["a", "b"]);
    for (const a of eco.agents) for (const n of NEEDS) expect(a.needs[n]).toBeGreaterThan(0);
    expect(eco.trees.length).toBeGreaterThanOrEqual(2);
  });

  it("does not mutate the previous state", () => {
    const eco = createEcosystem(world, pets);
    const copy = structuredClone(eco);
    stepEcosystem(eco, 1, mulberry32(3));
    expect(eco).toEqual(copy);
  });

  it("spawns critters and keeps everyone inside the world", () => {
    const eco = run(createEcosystem(world, pets), 30);
    expect(eco.critterSerial).toBeGreaterThan(0);
    for (const a of eco.agents) {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x).toBeLessThanOrEqual(1000);
      for (const n of NEEDS) expect(a.needs[n]).toBeGreaterThanOrEqual(0);
    }
  });

  it.each([
    { agentX: 10, friendX: 20, expected: 0 },
    { agentX: 990, friendX: 980, expected: 1000 },
  ])("clamps social targets at the world edges", ({ agentX, friendX, expected }) => {
    const eco = createEcosystem(world, pets);
    Object.assign(eco.agents[0], { x: agentX, action: "chat", targetId: "b", busy: null });
    Object.assign(eco.agents[1], { x: friendX, busy: 10 });
    const next = stepEcosystem(eco, 0.25, () => 0.5);
    expect(next.agents[0].targetX).toBe(expected);
    expect(next.agents[0].x).toBe(expected);
  });

  it.each([
    { friendX: 160, hugs: true },
    { friendX: 161, hugs: false },
  ])("only rewards hugs while the friend is nearby", ({ friendX, hugs }) => {
    const eco = createEcosystem(world, pets);
    Object.assign(eco.agents[0], { x: 100, action: "hug", targetId: "b", busy: 0.1 });
    Object.assign(eco.agents[1], { x: friendX, busy: 10 });
    const next = stepEcosystem(eco, 0.25, () => 0.5);
    expect(next.agents[0].affinity.b ?? 0).toBe(hugs ? 8 : 0);
    expect(next.log.some((entry) => entry.includes("hugged"))).toBe(hugs);
  });

  it("lets pets act on their needs, talk and form relationships over time", () => {
    const eco = run(createEcosystem(world, pets), 180);
    expect(eco.log.length).toBeGreaterThan(0);
    const bonds = eco.agents.flatMap((a) => Object.keys(a.affinity));
    expect(bonds.length).toBeGreaterThan(0);
  });

  it("prioritises the most urgent need", () => {
    const eco = createEcosystem(world, [pets[0]]);
    const agent = eco.agents[0];
    for (const n of NEEDS) agent.needs[n] = 100;
    agent.needs.thirst = 0;
    const scores = scoreActions(agent, eco, () => 0);
    const best = Object.entries(scores).sort((x, y) => y[1] - x[1])[0][0];
    expect(best).toBe("drink");
    // A lone pet has nobody to chat with.
    expect(scores.chat).toBe(0);
  });
});

describe("hunger mirrors real fullness", () => {
  it("starts each agent's hunger at its pet's fullness, clamped to 0..100", () => {
    const eco = createEcosystem(world, [
      { ...pets[0], hunger: 40 },
      { ...pets[1], hunger: 140 },
    ]);
    expect(eco.agents.map((a) => a.needs.hunger)).toEqual([40, 100]);
  });

  it("never drains or refills hunger while the world runs, even when pets eat or hunt", () => {
    // Given a starving and a full pet
    const eco = run(createEcosystem(world, [{ ...pets[0], hunger: 0 }, { ...pets[1], hunger: 100 }]), 120);
    // Then the simulation leaves both at their real fullness
    expect(eco.agents.map((a) => a.needs.hunger)).toEqual([0, 100]);
  });

  it("syncHunger updates only the listed pets and keeps identity when nothing changed", () => {
    const eco = createEcosystem(world, [{ ...pets[0], hunger: 20 }, { ...pets[1], hunger: 50 }]);
    expect(syncHunger(eco, new Map([["a", 20]]))).toBe(eco);
    const next = syncHunger(eco, new Map([["a", 87], ["ghost", 10]]));
    expect(next.agents.map((a) => a.needs.hunger)).toEqual([87, 50]);
    expect(eco.agents[0].needs.hunger).toBe(20);
  });

  it("syncHunger clamps out-of-range fullness and is a no-op for an empty map", () => {
    const eco = createEcosystem(world, [{ ...pets[0], hunger: 20 }]);
    expect(syncHunger(eco, new Map())).toBe(eco);
    expect(syncHunger(eco, new Map([["a", -5]])).agents[0].needs.hunger).toBe(0);
    expect(syncHunger(eco, new Map([["a", 250]])).agents[0].needs.hunger).toBe(100);
  });
});

describe("a low-Fullness pet does not loop on food", () => {
  const starving = () => createEcosystem(world, [{ ...pets[0], hunger: 0 }]);

  it("wants food while hungry and free of a recent snack", () => {
    const eco = starving();
    expect(eco.agents[0].snackCooldown).toBe(0);
    expect(scoreActions(eco.agents[0], eco, () => 0).eat).toBeGreaterThan(0);
  });

  it("ignores fruit and prey right after a snack, then gets peckish again", () => {
    // Given a starving pet that just snacked, with prey nearby
    const eco = starving();
    eco.critters = [{ id: "c", x: 10, dir: 1, hue: 0 }];
    eco.agents[0].snackCooldown = SNACK_COOLDOWN_SECONDS;
    const scores = scoreActions(eco.agents[0], eco, () => 0);
    expect(scores.eat).toBe(0);
    expect(scores.hunt).toBe(0);
    // When the cooldown runs out, food appeals again
    const later = stepEcosystem(eco, SNACK_COOLDOWN_SECONDS + 1, mulberry32(1));
    expect(later.agents[0].snackCooldown).toBe(0);
  });

  it("snacks at most once per cooldown window while Fullness stays empty", () => {
    let eco = starving();
    const rng = mulberry32(3);
    let snacks = 0;
    for (let t = 0; t < 240 * 4; t += 1) {
      const before = eco.agents[0].snackCooldown;
      eco = stepEcosystem(eco, 0.25, rng);
      if (eco.agents[0].snackCooldown > before) snacks += 1;
    }
    expect(snacks).toBeGreaterThan(0);
    expect(snacks).toBeLessThanOrEqual(Math.ceil(240 / SNACK_COOLDOWN_SECONDS));
    expect(eco.agents[0].needs.hunger).toBe(0);
  });
});
