# Implementation Tasks

Branch: `feat/notification-inbox`. **Blocked on product decisions in design.md and approval
of the migration.** Gate: `npm exec vitest run`, `npm run typecheck`, `npm run lint:app`,
`npm run build && npm run bundle:check`.

## 0. Decisions
- [ ] 0.1 Confirm retention, triggers, cadence, throttle storage; manual delete confirmed (Clear all / undo TBD).
- [ ] 0.2 Human approval for the `Notification` migration.

## 1. Model (pure)
- [ ] 1.1 `features/notifications/model/rules.ts` — one pure rule per kind → candidates with dedupKey.
- [ ] 1.2 `model/retention.ts` — cap/expiry/prune selection; `model/targets.ts` — allow-listed routes/actions + stale resolution.
- [ ] 1.3 Unit tests: each rule (fires / does not fire / time gates), dedup key stability, cap 50, expiry, stale & resolved targets.

## 2. Server
- [ ] 2.1 Prisma model + migration (after 0.2).
- [ ] 2.2 Repository: list/sync/markRead/delete/clearAll (soft delete via `deletedAt` tombstone), all scoped by `userId`; transactional prune.
- [ ] 2.3 Server actions with Zod contracts (not re-exported from `index.ts`).
- [ ] 2.4 Tests: idempotent sync (run twice → same rows), cross-account isolation, throttle, failure path.

## 3. Client
- [ ] 3.1 Store slice + snapshot wiring in `app/(root)/layout.tsx`.
- [ ] 3.2 `NotificationButton` + lazy `NotificationBubble` (CSS module, tokens, safe areas, reduced motion).
- [ ] 3.3 Destination pages honour `?action=` (habit check-in, pet feed/play, journal editor, todos due filter).
- [ ] 3.4 Tests: open/close (button, Escape, click-away), focus return, keyboard nav, empty, failed load + retry, deep link, stale target, delete one / clear all / delete failure rollback / deleted not regenerated, small viewport, no re-sync storm on re-render.

## 4. Docs
- [ ] 4.1 README + AGENTS.md (feature slice list) + owning skill note.
