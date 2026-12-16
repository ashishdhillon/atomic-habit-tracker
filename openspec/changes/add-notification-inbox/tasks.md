# Implementation Tasks

Branch: `feat/notification-inbox`. Decisions confirmed (design.md §Decisions). Gate: `npm exec vitest run`, `npm run typecheck`, `npm run lint:app`,
`npm run build && npm run bundle:check`.

## 0. Decisions
- [x] 0.1 Confirm retention, triggers, cadence, throttle storage, dismiss/delete + undo.
- [x] 0.2 Human approval for the `Notification` migration (write only, do not apply).

## 1. Model (pure)
- [x] 1.1 `features/notifications/model/rules.ts` — one pure rule per kind → candidates with dedupKey.
- [x] 1.2 cap/expiry/prune live in the repository transaction (`server/notifications.repository.ts`); `model/targets.ts` — allow-listed routes/actions + stale resolution.
- [x] 1.3 Unit tests: each rule (fires / does not fire / time gates), dedup key stability, cap 50, expiry, stale & resolved targets.

## 2. Server
- [x] 2.1 Prisma model + migration (after 0.2).
- [x] 2.2 Repository: list/sync/markRead/delete/clearAll /restore (soft tombstone via `dismissedAt`), all scoped by `userId`; transactional prune.
- [x] 2.3 Server actions with Zod contracts (not re-exported from `index.ts`).
- [x] 2.4 Tests: idempotent sync (run twice → same rows), cross-account isolation, throttle, failure path.

## 3. Client
- [x] 3.1 Inbox state in `ui/useNotificationInbox.ts` (loaded once via server action, outside the store snapshot); mounted in `app/(root)/layout.tsx`.
- [x] 3.2 `NotificationInbox` (button + bubble) + `NotificationCard` (CSS module, tokens, safe areas, reduced motion).
- [x] 3.3 Destination pages honour `?action=` via `NotificationActionFocus` + `data-notify-action` (habit Mark done, pet Feed / world, journal title, todos page).
- [x] 3.4 Tests: open/close (button, Escape, click-away), focus return, keyboard nav, empty, failed load + retry, deep link, stale target, delete one / clear all / delete failure rollback / deleted not regenerated, no re-sync storm on re-render.

## 4. Docs
- [x] 4.1 README + AGENTS.md (feature slice list) + owning skill note.

> Not automated: visual small-viewport check (layout is CSS-only: `min(22rem, 100vw - 2rem)`, `70dvh`, safe-area insets). Migration written, not applied.
