/**
 * The living ecosystem inside a pet world.
 *
 * A tiny "Sims-like" simulation that runs entirely in the browser:
 * - Each pet has needs (hunger, thirst, energy, fun, social, bladder, love,
 *   hygiene) that slowly drain, faster or slower depending on its traits.
 * - Every time a pet is free it scores all possible actions (eat fruit, drink,
 *   hunt a critter, nap, play, chat, hug, toilet, bathe, explore) by how
 *   urgent the related need is, nudged by personality and ambition, and picks
 *   the best one ("utility AI").
 * - The world has fruit trees that regrow, a pond, a bush for privacy, and
 *   wild critters that spawn, hop around and can be hunted.
 * - Pets talk to each other; good chats build friendship, grumpy ones don't.
 *
 * Everything here is pure: `stepEcosystem` takes a state and returns the next
 * one, with all randomness coming from the passed-in RNG. This keeps it fully
 * testable. It is scenery and play only — nothing is saved to the server and
 * it never changes the pet's real (persisted) health.
 *
 * Hunger is the one exception to "scenery only": it mirrors the companion's
 * real Fullness (persisted satiety) so the world card and the companion card
 * show the same food need. The ecosystem never drains or refills it itself;
 * the caller syncs it with `syncHunger` whenever satiety changes (feeding or
 * real-time decay).
 */

import { openingLine, replyLine, soloLine } from "./chatter";
import { deriveSeed, mulberry32, randInt } from "./genome";
import { decayMultiplier, hasTrait, personalityFor, type NeedId, type Personality } from "./personality";
import { WORLD_WIDTH, type World } from "./world";
import { AMBITION_ACTION, chooseAction } from "./ecosystem-decide";

export { scoreActions } from "./ecosystem-decide";

export const NEEDS: readonly NeedId[] = ["hunger", "thirst", "energy", "fun", "social", "bladder", "love", "hygiene"];

/** Base drain per second, in need points (needs run 0..100, 100 = satisfied). */
const BASE_DECAY: Record<NeedId, number> = {
  hunger: 1.2,
  thirst: 1.5,
  energy: 0.8,
  fun: 1.3,
  social: 1.1,
  bladder: 1.4,
  love: 0.7,
  hygiene: 0.6,
};

export type ActionId =
  | "eat"
  | "drink"
  | "hunt"
  | "sleep"
  | "play"
  | "chat"
  | "hug"
  | "toilet"
  | "bathe"
  | "explore";

/** Which need each action satisfies, and by how much when it finishes. */
const ACTION_REWARD: Record<ActionId, Partial<Record<NeedId, number>>> = {
  eat: {},
  drink: { thirst: 60 },
  hunt: { fun: 25 },
  sleep: { energy: 70 },
  play: { fun: 45, energy: -10 },
  chat: { social: 45, fun: 10 },
  hug: { love: 55, social: 15 },
  toilet: { bladder: 100 },
  bathe: { hygiene: 70, fun: 5 },
  explore: { fun: 20 },
};

/** Seconds spent doing an action once the pet arrives. */
const ACTION_SECONDS = 3;
/** World units a pet walks per second (critters are a little quicker). */
const PET_SPEED = 70;
const CRITTER_SPEED = 55;
const MAX_CRITTERS = 4;
const SPEECH_SECONDS = 3;
const MAX_LOG = 6;
const SOCIAL_REACH = 60;
/**
 * Seconds a pet ignores food after a snack. World snacks don't change real
 * Fullness, so without this a hungry pet would eat and hunt in an endless loop
 * until it is actually fed.
 */
export const SNACK_COOLDOWN_SECONDS = 30;

export interface Agent {
  id: string;
  name: string;
  personality: Personality;
  x: number;
  needs: Record<NeedId, number>;
  action: ActionId;
  /** Where the pet is walking to. */
  targetX: number;
  /** Id of the pet / critter / tree involved, if any. */
  targetId: string | null;
  /** Seconds left doing the action after arriving (null = still walking). */
  busy: number | null;
  speech: { text: string; ttl: number } | null;
  ambitionProgress: number;
  /** Friendship with other pets, -100..100. */
  affinity: Record<string, number>;
  facing: 1 | -1;
  /** Seconds left before food (eat/hunt) appeals again; see SNACK_COOLDOWN_SECONDS. */
  snackCooldown: number;
}

export interface Tree {
  id: string;
  x: number;
  fruit: number;
  /** Seconds until the next fruit grows. */
  regrow: number;
}

export interface Critter {
  id: string;
  x: number;
  dir: 1 | -1;
  hue: number;
}

export interface EcosystemState {
  time: number;
  agents: Agent[];
  trees: Tree[];
  pond: { x: number; width: number };
  bush: { x: number };
  critters: Critter[];
  nextCritterIn: number;
  critterSerial: number;
  /** Recent notable events, newest first, for the activity feed. */
  log: string[];
}

export interface EcosystemPet {
  id: string;
  name: string;
  seed: number;
  /** Real fullness as 0..100 (satiety ratio × 100). Omitted = random start. */
  hunger?: number;
}

/**
 * Overwrite each agent's hunger with the pet's real fullness (0..100). Agents
 * missing from `hungerById` are left untouched. Pure: returns a new state, or
 * the same one when nothing changed.
 */
export function syncHunger(state: EcosystemState, hungerById: ReadonlyMap<string, number>): EcosystemState {
  if (!state.agents.some((a) => hungerById.has(a.id) && a.needs.hunger !== clamp(hungerById.get(a.id)!))) return state;
  return {
    ...state,
    agents: state.agents.map((a) =>
      hungerById.has(a.id) ? { ...a, needs: { ...a.needs, hunger: clamp(hungerById.get(a.id)!) } } : a,
    ),
  };
}

/** Build the starting ecosystem for a world and its pets. Deterministic. */
export function createEcosystem(world: World, pets: readonly EcosystemPet[]): EcosystemState {
  const rng = mulberry32(deriveSeed(world.seed, `eco:${world.theme.id}`));
  const pondWidth = randInt(rng, 90, 140);
  const pondX = randInt(rng, 80, WORLD_WIDTH - 80 - pondWidth);
  const treeCount = randInt(rng, 2, 3);
  const trees: Tree[] = Array.from({ length: treeCount }, (_, i) => ({
    id: `tree-${i}`,
    x: Math.round((WORLD_WIDTH / treeCount) * (i + 0.5)) + randInt(rng, -40, 40),
    fruit: randInt(rng, 2, 4),
    regrow: 6,
  }));
  return {
    time: 0,
    agents: pets.map((pet) => {
      const personality = personalityFor(pet.seed);
      const petRng = mulberry32(deriveSeed(pet.seed, "eco-start"));
      const needs = Object.fromEntries(NEEDS.map((n) => [n, randInt(petRng, 55, 95)])) as Record<NeedId, number>;
      if (pet.hunger !== undefined) needs.hunger = clamp(pet.hunger);
      const x = randInt(petRng, 60, WORLD_WIDTH - 60);
      return {
        id: pet.id,
        name: pet.name,
        personality,
        x,
        needs,
        action: "explore",
        targetX: x,
        targetId: null,
        busy: 0,
        speech: null,
        ambitionProgress: 0,
        affinity: {},
        facing: 1,
        snackCooldown: 0,
      };
    }),
    trees,
    pond: { x: pondX, width: pondWidth },
    bush: { x: randInt(rng, 40, WORLD_WIDTH - 40) },
    critters: [],
    nextCritterIn: 2,
    critterSerial: 0,
    log: [],
  };
}

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
function say(agent: Agent, text: string) {
  agent.speech = { text, ttl: SPEECH_SECONDS };
}

function pushLog(state: EcosystemState, entry: string) {
  state.log = [entry, ...state.log].slice(0, MAX_LOG);
}

/** Apply an action's reward and side effects once the pet finishes doing it. */
function finishAction(agent: Agent, state: EcosystemState, rng: () => number) {
  const reward = { ...ACTION_REWARD[agent.action] };
  let succeeded = true;
  if (agent.action === "eat") {
    const tree = state.trees.find((t) => t.id === agent.targetId);
    if (tree && tree.fruit > 0) {
      tree.fruit -= 1;
      agent.snackCooldown = SNACK_COOLDOWN_SECONDS;
      say(agent, soloLine("eat", rng));
    } else succeeded = false;
  } else if (agent.action === "drink" || agent.action === "bathe" || agent.action === "toilet" || agent.action === "play") {
    say(agent, soloLine(agent.action, rng));
  } else if (agent.action === "sleep") {
    say(agent, soloLine("sleep", rng));
  } else if (agent.action === "hug") {
    const friend = state.agents.find((a) => a.id === agent.targetId);
    if (friend && Math.abs(friend.x - agent.x) <= SOCIAL_REACH) {
      friend.needs.love = clamp(friend.needs.love + 40);
      bond(agent, friend, 8);
      say(agent, "*hug*");
      pushLog(state, `${agent.name} hugged ${friend.name}`);
    } else succeeded = false;
  }
  if (!succeeded) return;
  for (const [need, amount] of Object.entries(reward) as [NeedId, number][]) {
    agent.needs[need] = clamp(agent.needs[need] + amount);
  }
  if (AMBITION_ACTION[agent.personality.ambition.id] === agent.action) {
    agent.ambitionProgress = Math.min(agent.personality.ambition.target, agent.ambitionProgress + 1);
  }
}

function bond(a: Agent, b: Agent, amount: number) {
  a.affinity[b.id] = clamp((a.affinity[b.id] ?? 0) + amount, -100, 100);
  b.affinity[a.id] = clamp((b.affinity[a.id] ?? 0) + amount, -100, 100);
}

/** Two pets meet: an opening line, a reply, and their friendship shifts. */
function converse(speaker: Agent, listener: Agent, state: EcosystemState, rng: () => number) {
  say(speaker, openingLine(speaker.personality, rng));
  const reply = replyLine(listener.affinity[speaker.id] ?? 0, listener.personality, rng);
  listener.speech = { text: reply, ttl: SPEECH_SECONDS + 1 };
  const friendly = !hasTrait(speaker.personality, "grumpy") && !hasTrait(listener.personality, "grumpy");
  bond(speaker, listener, friendly ? 6 : rng() < 0.5 ? 2 : -4);
  listener.needs.social = clamp(listener.needs.social + 25);
  pushLog(state, `${speaker.name} chatted with ${listener.name}`);
}

/** Advance the whole ecosystem by `dt` seconds. Pure: returns a new state. */
export function stepEcosystem(prev: EcosystemState, dt: number, rng: () => number): EcosystemState {
  const state: EcosystemState = structuredClone(prev);
  state.time += dt;

  // Fruit regrows slowly on every tree.
  for (const tree of state.trees) {
    tree.regrow -= dt;
    if (tree.regrow <= 0) {
      tree.fruit = Math.min(4, tree.fruit + 1);
      tree.regrow = 8;
    }
  }

  // Wild critters spawn over time and hop around.
  state.nextCritterIn -= dt;
  if (state.nextCritterIn <= 0 && state.critters.length < MAX_CRITTERS) {
    state.critterSerial += 1;
    const fromLeft = rng() < 0.5;
    state.critters.push({
      id: `critter-${state.critterSerial}`,
      x: fromLeft ? 10 : WORLD_WIDTH - 10,
      dir: fromLeft ? 1 : -1,
      hue: randInt(rng, 0, 359),
    });
    state.nextCritterIn = 5 + rng() * 6;
  }
  for (const c of state.critters) {
    if (rng() < 0.02) c.dir = c.dir === 1 ? -1 : 1;
    c.x += c.dir * CRITTER_SPEED * dt;
    if (c.x < 10 || c.x > WORLD_WIDTH - 10) {
      c.dir = c.dir === 1 ? -1 : 1;
      c.x = Math.min(WORLD_WIDTH - 10, Math.max(10, c.x));
    }
  }

  for (const agent of state.agents) {
    for (const need of NEEDS) {
      // Hunger mirrors real fullness and is synced by the caller, not simulated.
      if (need === "hunger") continue;
      // A sleeping pet barely drains energy and recovers it instead.
      const rate = agent.action === "sleep" && agent.busy !== null && need === "energy" ? -6 : BASE_DECAY[need];
      agent.needs[need] = clamp(agent.needs[need] - rate * decayMultiplier(agent.personality, need) * dt * 0.5);
    }
    agent.snackCooldown = Math.max(0, agent.snackCooldown - dt);
    if (agent.speech) {
      agent.speech.ttl -= dt;
      if (agent.speech.ttl <= 0) agent.speech = null;
    }

    if (agent.busy === null) {
      // Moving targets: follow the critter or friend being approached.
      if (agent.action === "hunt") {
        const prey = state.critters.find((c) => c.id === agent.targetId);
        if (!prey) {
          // Someone else caught it first: rethink.
          chooseAction(agent, state, rng);
          continue;
        }
        agent.targetX = prey.x;
      } else if (agent.action === "chat" || agent.action === "hug") {
        const friend = state.agents.find((a) => a.id === agent.targetId);
        if (friend) agent.targetX = clamp(friend.x + (friend.x > agent.x ? -30 : 30), 0, WORLD_WIDTH);
      }
      const gap = agent.targetX - agent.x;
      const step = PET_SPEED * dt * (hasTrait(agent.personality, "active") ? 1.3 : 1);
      if (Math.abs(gap) > step) {
        agent.x += Math.sign(gap) * step;
        agent.facing = gap > 0 ? 1 : -1;
        continue;
      }
      agent.x = agent.targetX;
      // Arrived: hunting and chatting resolve right away, the rest take time.
      if (agent.action === "hunt") {
        state.critters = state.critters.filter((c) => c.id !== agent.targetId);
        agent.snackCooldown = SNACK_COOLDOWN_SECONDS;
        say(agent, soloLine("hunt", rng));
        pushLog(state, `${agent.name} caught a critter`);
      } else if (agent.action === "chat") {
        const friend = state.agents.find((a) => a.id === agent.targetId);
        if (friend) converse(agent, friend, state, rng);
      }
      agent.busy = ACTION_SECONDS;
      continue;
    }

    agent.busy -= dt;
    if (agent.busy <= 0) {
      finishAction(agent, state, rng);
      chooseAction(agent, state, rng);
    }
  }
  return state;
}

/** The lowest need, used for a quick status icon. */
export function lowestNeed(agent: Agent): NeedId {
  return NEEDS.reduce((a, b) => (agent.needs[b] < agent.needs[a] ? b : a));
}
