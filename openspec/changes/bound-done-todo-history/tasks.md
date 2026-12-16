# Implementation Tasks

**Blocked on product approval of the policy in `proposal.md` / `design.md` (issue #69).**
No deletion logic, migration or job is to be written or run before then.

## 0. Approval
- [ ] 0.1 Product confirms option B, retention length and the open questions in design.md
- [ ] 0.2 Human approves the Prisma migration (high risk per AGENTS.md)

## 1. Measure (read-only)
- [ ] 1.1 Add a read-only script reporting per-user done counts by month and `Todo`/`TodoHabit` table sizes
- [ ] 1.2 Record baseline numbers in the PR

## 2. Schema
- [ ] 2.1 Add `TodoDoneSummary` model + migration (unique on userId, month, seriesKey)

## 3. Compaction
- [ ] 3.1 Pure cutoff/eligibility helpers in `features/todos/model/` with unit tests (exact cutoff)
- [ ] 3.2 Batched, per-user, locked, transactional compaction repository
- [ ] 3.3 Tests: large history, recurring successor, reopen race, repeated and interrupted runs, cross-user isolation
- [ ] 3.4 Identity/habit totals read summaries + live rows; equality test before/after

## 4. UI and docs
- [ ] 4.1 Summary list after the last Load older page
- [ ] 4.2 Backup/README note on summary-only history before the cutoff

## 5. Verify
- [ ] 5.1 Re-run measurement script on seeded data; detail rows bounded
- [ ] 5.2 `npm exec vitest run`, `npm run typecheck`, `npm run lint:app`, build + bundle check
