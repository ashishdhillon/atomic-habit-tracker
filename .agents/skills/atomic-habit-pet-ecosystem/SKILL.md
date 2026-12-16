---
name: atomic-habit-pet-ecosystem
description: Data model, pure engine, mutation API, store wiring, and UI for the Atomicly Pet Ecosystem (`/pet`) — a procedural, evolving, mortal Tamagotchi world with no hardcoded pets. Use when touching anything under `features/pet/model/`, `features/pet/server/`, `features/pet/actions.ts`, `features/pet/contracts.ts`, `app/(root)/pet/`, or `features/pet/ui/`; when balancing food/decay/evolution; or when reasoning about adoption caps, feeding, moods, or permanent death. Source of truth for the food economy, survival tuning, and ecosystem rules.
---

# Atomicly Pet Ecosystem

> **TL;DR:** Every pet is generated deterministically from a **genome** (`seed` + `temperament`) — there are **no hardcoded pets**. Pure engine in `features/pet/model/`, persisted in Postgres (`Pet` + `PetFeedLog`) via `features/pet/server/`, mutated through `features/pet/actions.ts`, cached optimistically in `features/pet/store.ts` (composed by `lib/store`), rendered by `features/pet/ui/` (route shell `app/(root)/pet/page.tsx`). Feeding is funded by doing habits & journalling. Pets decay in real time and **die permanently** if neglected.

## 1. Where things live

| Layer | File(s) |
|---|---|
| Pure engine (barrel) | `features/pet/model/pet-view.ts` (re-exported by the `features/pet/index.ts` barrel) — `MAX_ALIVE_PETS=3`, `PetRecord`, `PetView`, `buildPetView(record, ctx)` |
| Genome / temperaments | `features/pet/model/genome.ts` — seeded PRNG, `TEMPERAMENTS`, `randomSeed`, trait decoding |
| Sprite | `features/pet/model/sprite.ts` — deterministic bilateral-symmetry pixel art from `(genome, stage)` |
| Evolution | `features/pet/model/evolution.ts` — stage ladder, `stageForFeeds`, `feedsUntilNextStage`, `didEvolve` |
| Simulation | `features/pet/model/simulation.ts` — per-day vitals decay, feeding, permanent death |
| Mood | `features/pet/model/mood.ts` — `deriveMood(vitals, ctx)` → 8 moods + idle animation |
| Food economy | `features/pet/model/food.ts` — `FOOD_PER_HABIT`, `FOOD_PER_JOURNAL`, `FOOD_PER_TODO`, `MAX_TODO_FOOD_PER_DAY`, `earnedFoodFrom` |
| Age label | `features/pet/model/age.ts` — `formatAge(ageMs)` |
| World | `features/pet/model/world.ts` — seeded `generateWorld(seed, theme)` (meadow/metal/fantasy/ocean/desert/cosmic), stair-stepped pixel terrain; pets stand on `groundYAt(world, x)`. Rendered by `features/pet/ui/world/PetWorld.tsx`; Fly/theme chips regenerate scenery client-side (not persisted) |
| Living ecosystem | `personality.ts` (3 traits + ambition from seed), `ecosystem.ts` / `ecosystem-decide.ts` (pure client-only utility AI over 8 needs), `chatter.ts` (speech); ticked every 250 ms by `ui/world/useEcosystem.ts`, not persisted; `PetStatusPanel.tsx` shows needs, traits and the event log |
| Repository | `features/pet/server/` — `listPets`, `adoptPet`, `feedPet`, `buryPet`, `deletePet`, `countEarnedFoodToday`, `countFeedsUsedToday` |
| Server actions | `features/pet/actions.ts` — `adoptPetAction`, `feedPetAction`, `buryPetAction`, `deletePetAction` |
| Zod contracts | `features/pet/contracts.ts` — `petAdoptSchema`, `petFeedSchema`, `petBurySchema`, `petDeleteSchema` |
| Store wiring | `features/pet/store.ts` (composed into `useStore` by `lib/store/index.ts`) — `adoptPet`/`feedPet`/`buryPet`/`deletePet` callbacks; state `pets`, `petFeedsUsedToday` |
| UI | `app/(root)/pet/page.tsx` (thin route) → `features/pet/ui/` — `PetEcosystem.tsx`, `usePetEcosystem.ts` (store wiring + client food math), `PetCard.tsx`, `AdoptPanel.tsx`, `FoodPanel.tsx`, colocated `*.module.css` |
| Sprite rendering | `features/pet/ui/MoodSprite.tsx` (Framer Motion `m` idle loops, reduced-motion aware) over `features/pet/ui/PixelSprite.tsx` |
| DB schema | `prisma/schema.prisma` — `Pet`, `PetFeedLog` models |
| Nav | `components/nav/nav-items.ts` — **Pet** is a top-level destination (sidebar + mobile tab bar, Alt+Shift+P) |

## 2. Data flow

1. `getStoreSnapshot` loads `pets` + `petFeedsUsedToday` into the store (`app/(root)/layout.tsx`).
2. `PetEcosystem` converts each store `Pet` → engine `PetRecord` and calls `buildPetView(record, { now, hour })` every `useNow` tick to simulate vitals forward and derive sprite/mood/stage live.
3. Mutations go through the store callbacks → server actions → `features/pet/server/` → Prisma. The repo is **authoritative**; the store is optimistic.
   - **Optimistic feed must simulate first:** `store.feedPet` advances the pet's vitals to *now* (`simulatePet` + `feedVitals`) **before** adding the feed, exactly like the server. Adding the feed to the stored (stale) `satiety` instead would make a hungry pet's bar jump to full and then snap back when the authoritative value arrives.

## 3. The economy (food)

`features/pet/model/food.ts` is the single source of truth, used by **both** client (optimistic) and server (authoritative):

- **`FOOD_PER_HABIT = 3`** — each habit completed today grants 3 feeds.
- **`FOOD_PER_JOURNAL = 1`** — each reflective act grants 1: a Journal-tab entry, a habit journal note, and a saved Weekly Review.
- **`FOOD_PER_TODO = 1`**, capped at **`MAX_TODO_FOOD_PER_DAY = 3`** — each todo completed today grants 1, but todos never add more than 3 a day (no farming by splitting tasks). Reopening a todo clears `completedOn`, so its food is withdrawn automatically (spent food is never refunded).
- `earnedFoodFrom({ habitsCompleted, journalEntries, habitJournals, weeklyReviews, todosCompleted })` totals them.

**Shared daily pool:** `availableFood = earnedToday − feedsUsedToday`.
- Server: `countEarnedFoodToday(userId, dateKey, db)` counts habits (`done`), journal entries, habit-journal notes (`journal != null`) by `dateKey`, and weekly reviews whose `createdAt` falls on the UTC day `dateKey` (`reviewFoodDayKey`: each review earns once, on the day it was first saved), plus todos with `{ status: 'done', completedOn: dateKey }`. `countFeedsUsedToday` sums `PetFeedLog.amount`.
- Client: `usePetEcosystem` (used by `PetEcosystem`) mirrors the same counts from store arrays (habits' `history[today]`, `store.journal` by `date`, `store.weeklyReviews` with `reviewFoodDayKey(createdAt) === todayKey()`, `store.todos` done with `completedOn === todayKey()`) because the `(root)` layout does **not** re-run on client-side nav, so optimistic food must be computed client-side too.

## 4. Simulation & survival (`features/pet/model/simulation.ts`)

Per-**day** model (was per-hour in the first version):

| Constant | Value | Meaning |
|---|---|---|
| `MAX_SATIETY` | `3` | banks ~3 days of food |
| `MAX_HEALTH` | `100` | health only drains via starvation |
| `SATIETY_DECAY_PER_DAY` | `0.7` | × `metabolism`; kept < 1 so **one feed/day survives** even fiery (1.3 → 0.91/day) |
| `HEALTH_DRAIN_PER_DAY` | `25` | × `1/resilience`; ~4 days of empty belly → death |
| `HEALTH_REGEN_PER_DAY` | `30` | recovers while satiety > 0 |

- `simulatePet(vitals, tuning, now)` is **pure** and idempotent ("simulate on read"). Satiety decays first; health only drains **after** satiety hits 0; death pins a precise `diedAt` and freezes the pet (no resurrection).
- `feedVitals`, `satietyCapacity` (`MAX_SATIETY − floor(satiety)`, so a pet one day past full still has room for a feed — the daily-feed rule), `initialVitals` (satiety `round(MAX/2)=2`, full health), `tuningFor(temperament)`, `satietyRatio`, `healthRatio`.
- **Schema quirk:** `Pet.satiety @default(4)` is a harmless fallback only — `adoptPet` always sets satiety explicitly, so the >`MAX_SATIETY` default never applies (avoids a migration).

## 5. Evolution (`features/pet/model/evolution.ts`)

Stages by **lifetime** feeds (`totalFeeds`), thresholds `STAGE_FEED_THRESHOLDS = [0, 1, 8, 20, 45]`:
`egg → hatchling → juvenile → adult → elder`. `didEvolve(before, after)` flags a stage crossing so the UI can celebrate. Note: with `FOOD_PER_HABIT=3`, lifetime feeds (and thus evolution) accrue ~3× faster than the original 1-feed model.

## 6. Moods (`features/pet/model/mood.ts`)

`deriveMood(vitals, { now, hour })` resolves one of **8** moods (each with an idle animation), in **priority order**:

`dead` (not alive) → `sick` (healthRatio ≤ 0.3) → `excited` (just fed within ~90s & satiety > 0.25) → `inLove` (satiety ≥ 0.95 & health ≥ 0.95) → `hungry` (satietyRatio ≤ 0.15) → `sleeping` (night: hour ≥ 22 or < 6, & satiety > 0.3) → `happy` (satietyRatio ≥ 0.6) → `content` (else).

Thresholds use **ratios** (`satiety/MAX_SATIETY`), so changing `MAX_SATIETY` is mood-safe. All 8 are reachable.

## 7. Ecosystem rules (`features/pet/server/`)

- **Alive cap:** at most `MAX_ALIVE_PETS = 3` alive pets (defined once in `features/pet/model/pet-view.ts`, re-exported from the repo so client & server share it).
- **Monthly adoption limit:** `adoptPet` blocks if any **living** `Pet.bornAt` falls in the current calendar month (local time). **Releasing/deleting a pet — or its death — frees that month's slot immediately** (only alive pets are counted), so a delete-then-adopt works instantly and a pet that passes away is a fresh start, not a month-long lockout.
- **`adoptPet`** returns an `AdoptResult` union: `{ ok: true, pet }` | `{ ok: false, reason: 'cap'|'monthly' }`. It returns a reason code instead of throwing because **Next.js strips thrown server-action error *messages* in production** (replacing them with a generic digest) — the store maps the code to a user-facing message.
- **`feedPet`** returns a `FeedResult` union: `{ ok: true, pet, fedAmount, evolved }` | `{ ok: false, reason: 'not_found'|'dead'|'no_food'|'full', pet? }`. The fed amount is clamped by both remaining food pool and `satietyCapacity`.
- **`buryPet`** removes a pet **only after it has died** ("Lay to rest" in the graveyard). **`deletePet`** removes **any** pet, alive or dead ("Release" button on living cards, confirm-gated in `PetCard`).
- `persistDeathIfNeeded` makes death permanent on read.

## 7a. Care, supplies and flights (`model/care.ts`, `server/care.repository.ts`, `care-store.ts`)

- Seven care needs (thirst, energy, fun, social, bladder, love, hygiene) decay per day (`CARE_DECAY_PER_DAY`); hunger stays Fullness and uses Feed. `NEED_GUIDANCE` explains all 8.
- `CARE_ACTIONS`: drink/clean/play spend 1 water/soap/toy from the current world; rest/potty/talk/cuddle are free. Per-pet daily limits: 3 each, talk/cuddle 5. Refused when the need is ≥ `CARE_FULL_AT` (95).
- `WORLD_POOL = { water: 6, soap: 3, toys: 4 }` per day. One **supply flight** a day (`flightEligibility`: a habit done today, or ≥ 80 % of supplies spent) adds a fresh pool; every other flight is scenery only.
- Neglect: a need under `NEGLECT_THRESHOLD` (20) drains `NEGLECT_DRAIN_PER_DAY` health per neglected need (÷ resilience) via `simulateLife`; death stays permanent. Always use `simulateLife` (not bare `simulatePet`) where a pet has care.
- `carePet` / `flyWorld` return reason codes (`limit`, `depleted`, `full`, `duplicate`, `stale_day`, `dead`, `not_found`; flights `used`, `not_earned`, `stale_day`) and run behind a per-user advisory lock with a unique `requestId`. The day is the browser's (`userDayKey`); a day earlier than one already used is `stale_day`.
- Snapshot: `petCareByDay` for each `possibleUserDays()`; the store picks `todayKey()` as `petCareToday`.

## 8. Tests

- Engine units: `features/pet/model/__tests__/` — `genome`, `sprite`, `evolution`, `simulation`, `mood`, `food`, `age`.
- Repository integration (mock Prisma): `features/pet/server/__tests__/pets.repository.test.ts` — alive cap, monthly limit, food sources, clamping, evolution, death, bury, delete. Set `process.env.DATABASE_URL` in `beforeEach` (repo calls `validateDatabaseUrl()`).
- Store slice: `features/pet/__tests__/store.test.ts`, `care-store.test.ts`.
- Care: `model/__tests__/care.test.ts`, `server/__tests__/care.repository.test.ts`, `ui/world/__tests__/PetCareNeeds.test.tsx`.
- Component: `features/pet/ui/__tests__/PetEcosystem.test.tsx` (food display, feed, adopt, age/feeds, release, journalling food) and `AdoptPanel.test.tsx`.
- E2E: `e2e/pet-adoption.spec.ts` (helpers in `e2e/pet-helpers.ts`) — complete habit → adopt → feed → release (needs Playwright + DB).

## 9. Gotchas

- **No hardcoded pets** — appearance is a pure function of `(seed, temperament, stage)`. Never special-case a named pet.
- Keep the food formula in `earnedFoodFrom` and reuse it on both sides; never duplicate the maths inline.
- Repo count mocks must inspect the `where` clause: `pet.count` answers both alive-count and born-this-month; `habitCheckIn.count` answers both completions and journal notes.
- Pets persist in **Postgres**, not `localStorage` (the legacy `atomicly:pet` mirror is gone).
