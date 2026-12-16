"use client";

import { m, useReducedMotion } from "framer-motion";
import { Plane, Shuffle } from "lucide-react";
import { useMemo, useState, type CSSProperties } from "react";

import { useStoreContext } from "@/components/StoreProvider";
import { Button } from "@/components/ui";
import { todayKey } from "@/lib/helpers";

import {
  WORLD_HEIGHT,
  WORLD_THEMES,
  WORLD_WIDTH,
  flightEligibility,
  generateWorld,
  groundYAt,
  mulberry32,
  nextRandomTheme,
  randomSeed,
  type PetView,
  type WorldThemeId,
} from "../..";
import { MoodSprite } from "../MoodSprite";
import { EcosystemLayer } from "./EcosystemLayer";
import { PetStatusPanel } from "./PetStatusPanel";
import { useEcosystem } from "./useEcosystem";
import { WorldProps } from "./WorldProps";
import styles from "./PetWorld.module.css";

/** Convert a world coordinate to a percentage of the stage (for CSS positioning). */
const pct = (value: number, total: number) => `${(value / total) * 100}%`;

/**
 * PetWorld is the pets' habitat: a procedurally generated landscape (see
 * `model/world.ts`) where every living companion lives a little Sims-like life
 * (`model/ecosystem.ts`): needs, traits, fruit, water, critters and chatter.
 * The "Fly" button takes the whole party to a brand-new world — either a
 * chosen theme or a surprise one — by simply picking a fresh seed.
 *
 * The scenery lives in component state only. Supplies do not: once a day an
 * earned flight (a habit done today, or most supplies spent) asks the server
 * for a fresh pool; every other flight is scenery only. The first world uses a
 * fixed seed so every visit starts somewhere familiar.
 */
export function PetWorld({ pets }: { pets: readonly PetView[] }) {
  const reduceMotion = useReducedMotion();
  const [place, setPlace] = useState<{ seed: number; theme: WorldThemeId }>({ seed: 1, theme: "meadow" });
  const world = useMemo(() => generateWorld(place.seed, place.theme), [place]);
  const eco = useEcosystem(world, pets, reduceMotion);
  const petsById = useMemo(() => new Map(pets.map((p) => [p.id, p])), [pets]);
  const store = useStoreContext();
  const today = todayKey();
  // Habits finished this session count straight away (the snapshot may be older).
  const habitsDone = Math.max(
    store.petCareToday.habitsDone,
    store.habits.filter((h) => {
      const entry = h.history[today];
      return typeof entry === "object" && entry !== null ? entry.done : Boolean(entry);
    }).length,
  );
  const eligibility = flightEligibility({ ...store.petCareToday, habitsDone });

  /** Fly to a new world: a specific theme, or a random different one. */
  const fly = (theme?: WorldThemeId) => {
    const seed = randomSeed();
    setPlace({ seed, theme: theme ?? nextRandomTheme(place.theme, mulberry32(seed)) });
    if (eligibility.eligible) void store.flyWorld();
  };

  const flightHint = eligibility.eligible
    ? "Supply flight ready: your next flight brings fresh supplies."
    : eligibility.reason === "used"
      ? "Today's supply flight is used; flights are scenery only until midnight."
      : "Flights are scenery only. Complete a habit or use most supplies to earn a supply flight.";

  const gradientId = `pet-world-sky-${world.seed}`;

  return (
    <section aria-labelledby="pet-world-title" className={styles.section}>
      <div className={styles.header}>
        <div>
          <h2 id="pet-world-title" className={styles.title}>
            {world.theme.name}
          </h2>
          <p className={styles.blurb}>{world.theme.blurb}</p>
          <p className={styles.blurb} data-testid="flight-hint">
            {flightHint}
          </p>
        </div>
        <Button icon={<Plane />} onClick={() => fly()}>
          Fly
        </Button>
      </div>

      <div className={styles.destinations} role="group" aria-label="Fly to a world">
        {WORLD_THEMES.map((theme) => (
          <button
            key={theme.id}
            type="button"
            className={styles.chip}
            aria-pressed={theme.id === place.theme}
            onClick={() => fly(theme.id)}
          >
            {theme.name.replace(" World", "")}
          </button>
        ))}
        <button
          type="button"
          className={styles.chip}
          onClick={() => fly(place.theme)}
          aria-label="Regenerate this world"
        >
          <Shuffle size={14} aria-hidden="true" />
        </button>
      </div>

      {/* Keyed by world so each flight replays a short "landing" fade-in. */}
      <m.div
        key={`${world.theme.id}-${world.seed}`}
        className={styles.stage}
        data-motion-fallback
        initial={reduceMotion ? false : { opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.5 }}
      >
        <svg
          className={styles.scene}
          viewBox={`0 0 ${WORLD_WIDTH} ${WORLD_HEIGHT}`}
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          role="img"
          aria-label={`${world.theme.name} landscape`}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={world.sky[0]} />
              <stop offset="1" stopColor={world.sky[1]} />
            </linearGradient>
          </defs>
          <rect width={WORLD_WIDTH} height={WORLD_HEIGHT} fill={`url(#${gradientId})`} />
          {/* A square pixel sun/moon fits the retro RPG look. */}
          <rect
            x={world.orb.x - world.orb.r}
            y={world.orb.y - world.orb.r}
            width={world.orb.r * 2}
            height={world.orb.r * 2}
            fill={world.orb.color}
          />
          {world.particles.map((p, i) => (
            <m.rect
              key={i}
              x={p.x}
              y={p.y}
              width={Math.ceil(p.size) * 2}
              height={Math.ceil(p.size) * 2}
              fill={world.particleColor}
              animate={reduceMotion ? undefined : { y: [0, -18, 0], opacity: [0.3, 1, 0.3] }}
              transition={{ duration: p.duration, delay: p.delay, repeat: Infinity, ease: "easeInOut" }}
            />
          ))}
          {world.terrain.map((layer, i) => (
            <path key={i} d={layer.path} fill={layer.fill} />
          ))}
          <WorldProps props={world.props} />
          <EcosystemLayer world={world} eco={eco} />
        </svg>

        {eco.agents.map((agent) => {
          const pet = petsById.get(agent.id);
          if (!pet) return null;
          // Live simulation position, passed to CSS as variables (dynamic data).
          const position = {
            "--x": pct(agent.x, WORLD_WIDTH),
            "--y": pct(groundYAt(world, agent.x), WORLD_HEIGHT),
            "--facing": agent.facing,
          } as CSSProperties;
          return (
            <div key={agent.id} className={styles.pet} data-testid="world-pet" data-action={agent.action} style={position}>
              {agent.speech ? (
                <span className={styles.bubble} data-testid="speech-bubble">
                  {agent.speech.text}
                </span>
              ) : null}
              <div className={styles.flip}>
                <MoodSprite
                  sprite={pet.sprite}
                  label={`${pet.name} exploring the ${world.theme.name}`}
                  animation={agent.action === "sleep" && agent.busy !== null ? "slump" : agent.action === "play" ? "bounce" : pet.mood.animation}
                  pixelSize={4}
                />
              </div>
              <span className={styles.name}>{pet.name}</span>
            </div>
          );
        })}
      </m.div>

      <PetStatusPanel eco={eco} pets={petsById} status={store.petCareToday} onCare={(petId, action) => void store.carePet(petId, action)} />
    </section>
  );
}
