## Why

The world status card (`PetStatusPanel`) shows eight needs — Hunger, Thirst, Energy, Fun,
Social, Bladder, Love, Hygiene — but never tells the player what each one means or how to
help. The needs live only in the client-side ecosystem (`features/pet/model/ecosystem.ts`),
are never saved and never affect the pet's real health, so neglect has no consequence and
"Fly" (`PetWorld.tsx`) regenerates a world for free. Players need meaningful, bounded care
actions whose limits the server enforces. Issue #72.

> **Status: planning only. Stop for product approval** on care limits, flight rules,
> economy and neglect before any implementation. Every number below is a *proposed
> default* listed in `design.md` → "Open decisions".

## What Changes

- **Actionable meter guidance:** every need gets a short "what it means / how to help" hint
  and a primary player action, shown on the meter (reusing `HelpTip`).
- **Player care actions** (first release, proposed): Give drink (Thirst), Tuck in / rest
  (Energy), Potty help (Bladder), Clean (Hygiene), Play minigame (Fun), Talk (Social),
  Cuddle (Love). Hunger stays on the existing **Feed** flow — owned by #71, not changed here.
  Deferred to a later change: pet-to-pet relationship actions, owner relationship levels,
  a points shop for diverse food/drinks/snacks.
- **Finite world resources per day:** each world-day has a bounded pool (e.g. water,
  soap, toys) and each care action has a server-enforced per-pet daily limit. The UI shows
  remaining allowance and when it resets.
- **Persisted care state:** care needs that the player can affect are persisted server-side
  (simulate-on-read like satiety) so actions and neglect are authoritative.
- **Neglect consequences:** sustained low care needs produce visible states (moods, sprite
  cues, log lines) and slow health drain; under the existing rules prolonged neglect can lead
  to permanent death (`simulatePet` remains the only path to death).
- **Server-gated flight:** flying to a new world grants that world's fresh resources only
  when eligibility rules are met; repeated flights on the same day cannot refill resources.
- **Autonomous behaviour stays:** the utility-AI ecosystem keeps running; it consumes from
  the same world pool but can never exceed it.

## Capabilities

### New Capabilities
- `pet-care`: need guidance, bounded player care actions, daily world resources and
  allowances, neglect consequences, day rollover/time zone, and flight eligibility.

### Modified Capabilities
<!-- None in openspec/specs/ (pet ecosystem has no spec yet). Feeding is unchanged. -->

## Impact (if approved)

- **High risk:** new Prisma models/migration (e.g. `PetCare`, `PetCareLog`, `WorldDay`) —
  needs explicit human approval; not applied in this change.
- Model: `features/pet/model/care.ts` (pure decay/limits), small hooks into `simulation.ts`
  health drain and `mood.ts`.
- Server: `features/pet/server/care.ts`, `features/pet/actions.ts` (`carePetAction`,
  `flyWorldAction`), `contracts.ts` schemas.
- Store/UI: `features/pet/store.ts`, `PetStatusPanel.tsx`, `PetWorld.tsx`, new `CareActions`.
- Docs: `atomic-habit-pet-ecosystem` skill, README pet section.
- **Coordination with #71:** this change consumes whatever single source of truth #71 lands
  for Hunger/Fullness; it does not modify `feedPet`, food costs or evolution.
