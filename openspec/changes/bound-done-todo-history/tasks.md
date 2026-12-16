# Implementation Tasks

## 0. Approval
- [x] 0.1 Product confirms option B, 90-day retention and the notice (issue #69)
- [x] 0.2 Human approves writing the Prisma migration (applying it stays manual)

## 1. Measure (read-only)
- [x] 1.1 `npm run todos:history` reports done counts and `Todo`/`TodoHabit`/summary table sizes
- [ ] 1.2 Record baseline numbers (human, after the migration is applied)

## 2. Schema
- [x] 2.1 Add `TodoDoneSummary` model + migration (unique on userId, month, seriesKey) — not applied

## 3. Compaction
- [x] 3.1 Pure cutoff/eligibility helpers in `features/todos/model/` with unit tests (exact cutoff)
- [x] 3.2 Batched, per-user, locked, transactional compaction repository
- [x] 3.3 Tests: large history, recurring successor, reopen race, repeated and interrupted runs, cross-user isolation
- [x] 3.4 Identity totals read summaries + live rows; equality test before/after

## 4. UI and docs
- [x] 4.1 Summary list after the last Load older page
- [x] 4.2 Cleanup notice with backup link while rows await compaction

## 5. Verify
- [ ] 5.1 Re-run measurement script on real data after compaction (human)
- [x] 5.2 `npm exec vitest run`, `npm run typecheck`, `npm run lint:app`
