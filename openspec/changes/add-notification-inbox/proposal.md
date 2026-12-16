## Why

Signed-in users have no single place that tells them what needs attention: a hungry pet, a
habit due today, an overdue todo, a new Hall-of-Fame induction or an unwritten journal entry.
Issue #73 asks for a small, bounded, in-app inbox (no push/email) whose cards deep-link to the
**right page and the right action**.

## What Changes

- New feature slice `features/notifications/` (model / server / actions / store / ui).
- New Prisma model `Notification` (per-user, capped, deduplicated, expiring). Additive migration
  approved; written but not applied.
- Notifications are *derived* from existing data by pure rules in `model/` and inserted
  server-side when the inbox loads (throttled), keyed by a dedup key so reloads and re-renders can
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

- `prisma/schema.prisma` + migration (approved, not applied), `features/notifications/**`,
  `app/(root)/layout.tsx` (mounts the inbox and the deep-link focuser), `lib/store/` slice, tests, README/AGENTS.
- Bundle: small client component; verified with `bundle:check`.

## Decisions

Confirmed in PR comment 7763079831 — see design.md §Decisions. Migration approved
(written, not applied).
