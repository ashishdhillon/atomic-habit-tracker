# Implementation Tasks

> Approved 2026-12-16. #81 merged into this branch; implemented on top of it.
> Do not change `feedPet`/food costs. Write the migration only; never apply it.

## 0. Approval
- [x] 0.1 Product sign-off on caps, costs, flight criteria, neglect, first-release scope
- [x] 0.2 Human approval to write (not apply) additive migration (`Pet` care fields, `PetCareLog`, `WorldDay`)
- [x] 0.3 Wait for #81 to merge, rebase on master

## 1. Pure model
- [x] 1.1 `features/pet/model/care.ts`: `NEED_GUIDANCE`, care decay per day, limits, `applyCare`
- [x] 1.2 Neglect drain in `simulatePet` (via `simulateLife`); the neglect cue is a warning in the care panel rather than a new mood
- [x] 1.3 `flightEligibility(state)` pure predicate
- [x] 1.4 Unit tests: guidance for all 8 needs, decay, full/limit/depleted, neglect → death,
  recovery, rollover, flight eligible/ineligible, repeat flights grant nothing

## 2. Server
- [x] 2.1 Repository `care.repository.ts` with transactional checks + `requestId` idempotency
- [x] 2.2 `carePetAction`, `flyWorldAction` + Zod contracts (not re-exported from index)
- [x] 2.3 Repo tests: success, dead, limit, depleted, full, duplicate/parallel, tz skew

## 3. Store & UI
- [x] 3.1 Optimistic care with rollback + Toast per reason
- [x] 3.2 Meter guidance (`HelpTip`), action buttons, remaining allowance + reset text
- [x] 3.3 Fly button shows eligibility; scenery-only flights labelled
- [x] 3.4 Component tests; reduced motion respected

## 4. Docs & gate
- [x] 4.1 Update `atomic-habit-pet-ecosystem` skill + README
- [ ] 4.2 `npm exec vitest run`, `npm run typecheck`, `npm run lint:app`, build + bundle:check
