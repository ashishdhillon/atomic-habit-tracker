## Context

- Persisted vitals today: `satiety` + `health` (`simulation.ts`), death is permanent.
- Client-only needs: 8 needs in `ecosystem.ts`, ticked every 250 ms, reset on reload/flight.
- Food economy: `food.ts` daily pool earned from habits/journals/todos (`earnedFoodFrom`).
- Fly: `PetWorld.tsx` regenerates scenery client-side; nothing persisted.
- #71 / PR #81 makes world Hunger mirror persisted satiety (`syncHunger`, no hunger drain in
  `stepEcosystem`). This design builds on that and does not touch feeding.

## Goals / Non-Goals

Goals: guidance per need; bounded, server-enforced care actions; finite daily resources;
visible neglect; safe same-day flight; no farming. Non-goals (first release): points shop,
pet-to-pet relationship persistence, owner relationship levels, multiplayer.

## Decisions

1. **Persist only "care needs"** (Thirst, Energy, Bladder, Hygiene, Fun, Social, Love) as
   0..100 values with `careUpdatedAt`, simulated on read at a **per-day** rate (like
   satiety), not the client per-second rate. The client ecosystem keeps its fast animation
   loop but is seeded from, and clamped to, the persisted value; it never writes back.
2. **Care action = idempotent server mutation** `carePetAction({ petId, action, requestId })`.
   `requestId` (client UUID) is unique per user in `PetCareLog`, so duplicate/parallel
   submits apply once. Checks in a single transaction: pet alive → per-pet daily limit →
   world pool remaining → need not already full. Returns discriminated
   `{ ok: true, pet, remaining } | { ok: false, reason: 'not_found'|'dead'|'limit'|'depleted'|'full'|'duplicate' }`
   (no thrown messages — Next.js strips them).
3. **World-day pool:** `WorldDay(userId, dayKey, worldSeed, theme, water, soap, toys, ...)`.
   One row per user per `dayKey` per world. Autonomous behaviour draws from the client mirror
   of the same pool only for animation; authoritative depletion happens only via player
   actions.
4. **Day rollover / time zone:** `dayKey` uses the same key as the food economy
   (`todayKey()` / server `dateKey`) so food and care reset together. The UI shows
   "Resets at midnight (your local day)". Changing device time zone mid-day cannot create a
   second day: the server rejects a `dayKey` earlier than the latest stored one or more than
   one day ahead of server UTC.
5. **Neglect:** a need is *neglected* below 20 for a full simulated day. Each neglected need
   adds health drain (proposed 5/day per need, × `1/resilience`), applied in `simulatePet`
   so death stays on one path. Visible: `sick`/new `neglected` mood cues, meter turns
   warning colour, event-log line. Recovery: care stops the drain; health regen unchanged.
6. **Flight eligibility (anti-farming):** max **1 resource-granting flight per day**
   (proposed) and only if the current world's pool is ≥ 80% spent *or* at least one habit
   was completed today. Further flights the same day are allowed as **scenery only** — no new
   pool. Per-pet daily action limits are per pet, not per world, so flying never resets them.
7. **Guidance copy** lives in a pure `NEED_GUIDANCE` map in `model/care.ts` (shared by
   `HelpTip` and tests).

## Approved decisions (product sign-off 2026-12-16, PR #80 comment 7763078694)

The proposed defaults below were approved as written. The additive migration is approved
to be **written only, not applied**. Implementation starts after #81 merges, on top of it.

| # | Question | Decision |
|---|---|---|
| 1 | First-release actions | Drink, Rest, Potty, Clean, Play, Talk, Cuddle |
| 2 | Per-pet daily limit per action | 3 (Talk/Cuddle 5) |
| 3 | World pool per day | water 6, soap 3, toys 4; Talk/Cuddle/Rest/Potty free |
| 4 | Points cost (shop) | deferred; no point spend in v1 |
| 5 | Neglect threshold & drain | < 20 for 1 day; 5 health/day per need |
| 6 | Can neglect alone kill? | yes, slowly (~5+ days with several needs neglected) |
| 7 | Flight criteria | 1 granting flight/day; pool ≥ 80% spent or ≥ 1 habit done |
| 8 | Time zone policy | user local day, same key as food economy |
| 9 | Pet-to-pet / owner relationships | later change |

## Risks / Trade-offs

- New tables + migration (high risk, needs approval). Mitigation: additive only.
- More death pressure could feel punishing → slow drain, clear warnings, one-day grace.
- Client/server drift of needs → client clamps to server value on every snapshot.

## Implementation notes

- `WorldDay` keeps one row per `(userId, dayKey, slot)`. Slot 0 is the first world of the day; an earned flight writes slot 1. The highest slot is the current world, and `flightsUsed = slot`.
- A granted flight **adds** a fresh `WORLD_POOL` to what is left (it does not replace it), so a flight earned by a habit is never a loss. Only one per day (`DAILY_SUPPLY_FLIGHTS`).
- Care values are stored unclamped down to `CARE_FLOOR`, so the time each need became neglected follows from `care` + `careSimAt`; `simulateLife` splits the interval there and adds the neglect drain per piece. Existing pets get `careSimAt = now()` from the migration default, so no neglect is counted retroactively.
- Writes take `pg_advisory_xact_lock(hashtext('pet-care:' || userId))`; `PetCareLog(userId, requestId)` is unique, so retries are no-ops.
