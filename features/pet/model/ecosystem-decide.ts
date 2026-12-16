/**
 * Decision-making for the pet ecosystem ("utility AI"): score every possible
 * action by how urgent its need is, nudged by traits and the pet's ambition,
 * then pick the best and work out where to walk. See `ecosystem.ts`.
 */

import { randInt } from "./genome";
import { hasTrait } from "./personality";
import { WORLD_WIDTH } from "./world";
import type { ActionId, Agent, EcosystemState } from "./ecosystem";

/** Urgency grows sharply as a need empties (0 when full, 1 when empty). */
const urgency = (value: number) => ((100 - value) / 100) ** 2;

/** Which action best fits each ambition, so pets chase their life goals. */
export const AMBITION_ACTION: Record<string, ActionId> = {
  "master-hunter": "hunt",
  socialite: "chat",
  explorer: "explore",
  gourmet: "eat",
  soulmate: "hug",
  "zen-master": "sleep",
};

/** Score every action for a pet; the highest wins. Exported for tests. */
export function scoreActions(agent: Agent, state: EcosystemState, rng: () => number): Record<ActionId, number> {
  const n = agent.needs;
  const p = agent.personality;
  const others = state.agents.length > 1;
  const peckish = agent.snackCooldown <= 0;
  const fruit = peckish && state.trees.some((t) => t.fruit > 0);
  const scores: Record<ActionId, number> = {
    eat: fruit ? urgency(n.hunger) * (hasTrait(p, "foodie") ? 1.4 : 1) : 0,
    hunt: peckish && state.critters.length ? urgency(n.hunger) * (hasTrait(p, "brave") ? 1.3 : 0.7) : 0,
    drink: urgency(n.thirst),
    sleep: urgency(n.energy) * (hasTrait(p, "lazy") ? 1.4 : 1),
    play: urgency(n.fun) * (hasTrait(p, "playful") ? 1.4 : 1),
    chat: others ? urgency(n.social) * (hasTrait(p, "chatty") ? 1.4 : hasTrait(p, "shy") ? 0.6 : 1) : 0,
    hug: others ? urgency(n.love) * (hasTrait(p, "romantic") ? 1.4 : hasTrait(p, "loner") ? 0.5 : 1) : 0,
    toilet: urgency(n.bladder) * 1.2,
    bathe: urgency(n.hygiene) * (hasTrait(p, "neat") ? 1.4 : 1),
    explore: 0.08 * (hasTrait(p, "curious") || hasTrait(p, "active") ? 2 : 1),
  };
  const favourite = AMBITION_ACTION[p.ambition.id];
  if (scores[favourite] > 0) scores[favourite] += 0.08;
  for (const key of Object.keys(scores) as ActionId[]) {
    if (scores[key] > 0) scores[key] += rng() * 0.05;
  }
  return scores;
}

/** Decide what a free pet does next and where it should walk. */
export function chooseAction(agent: Agent, state: EcosystemState, rng: () => number) {
  const scores = scoreActions(agent, state, rng);
  const action = (Object.keys(scores) as ActionId[]).reduce((a, b) => (scores[b] > scores[a] ? b : a));
  agent.action = action;
  agent.targetId = null;
  agent.busy = null;
  const nearest = <T extends { x: number }>(list: T[]) =>
    list.reduce((a, b) => (Math.abs(b.x - agent.x) < Math.abs(a.x - agent.x) ? b : a));
  switch (action) {
    case "eat": {
      const tree = nearest(state.trees.filter((t) => t.fruit > 0));
      agent.targetX = tree.x;
      agent.targetId = tree.id;
      break;
    }
    case "hunt": {
      const critter = nearest(state.critters);
      agent.targetX = critter.x;
      agent.targetId = critter.id;
      break;
    }
    case "drink":
    case "bathe":
      agent.targetX = state.pond.x + state.pond.width / 2;
      break;
    case "toilet":
      agent.targetX = state.bush.x;
      break;
    case "chat":
    case "hug": {
      const friends = state.agents.filter((a) => a.id !== agent.id);
      // Prefer the friend we like most; strangers start at 0.
      const friend = friends.reduce((a, b) => ((agent.affinity[b.id] ?? 0) > (agent.affinity[a.id] ?? 0) ? b : a));
      agent.targetX = friend.x;
      agent.targetId = friend.id;
      break;
    }
    case "sleep":
      agent.targetX = agent.x;
      break;
    default:
      agent.targetX = randInt(rng, 40, WORLD_WIDTH - 40);
  }
}

