## Why

Signed-in users have no single place that tells them what needs attention: a hungry pet, a
habit due today, an overdue todo, a new Hall-of-Fame induction or an unwritten journal entry.
Issue #73 asks for a small, bounded, in-app inbox (no push/email) whose cards deep-link to the
**right page and the right action**.

## What Changes

- New feature slice `features/notifications/` (model / server / actions / store / ui).
- New Prisma model `Notification` (per-user, capped, deduplicated, expiring). **Requires a
  migration — High risk, needs explicit human approval before it is written or applied.**
- Notifications are *derived* from existing data by pure rules in `model/` and upserted
  server-side on layout load (throttled), keyed by a dedup key so reloads and re-renders can
  never create a storm.
- Floating bottom-right button + anchored scrollable bubble (dims background only while open;
  closes on button, click-away, Escape; returns focus to the button).
- Users can delete a notification (or clear all); deleted reminders are tombstoned so they
  are not regenerated.
- Each card carries a `target` = `{ route, action, entityId? }`. Opening resolves it against the
  current store; deleted/resolved targets show a friendly "no longer needed" state instead of
  a broken page.

## Capabilities

### New Capabilities
- `notification-inbox`: generation rules, retention, dedup, UI, deep links, isolation.

## Impact

- `prisma/schema.prisma` + migration (pending approval), `features/notifications/**`,
  `app/(root)/layout.tsx` (snapshot + mount button), `lib/store/` slice, tests, README/AGENTS.
- Bundle: UI bubble lazy-loaded (`next/dynamic`) so first-load stays under 230 KB gz.

## Open product decisions (BLOCKING — see design.md §Decisions needed)

Retention cap, expiry, trigger set and cadence are proposed below but **not final**.
Implementation does not start until they are confirmed.
