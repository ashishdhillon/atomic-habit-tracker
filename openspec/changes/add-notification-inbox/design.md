## Context

Data is already server-owned (Prisma repositories → `getStoreSnapshot()` → optimistic client
store). Pet hunger, habit schedules/check-ins, open todos, formation verdicts and journal
entries are all available server-side, so every reminder can be derived without new triggers
or background jobs. There is no cron/worker infrastructure (and Actions is disabled), so
generation runs lazily on authenticated requests.

## Proposed design

### Data model (migration — needs approval)

```prisma
model Notification {
  id        String    @id @default(cuid())
  userId    String
  kind      String    // pet_care | pet_play | habit_due | habit_missed | todo_count | achievement | journal
  dedupKey  String    // e.g. "habit_due:<habitId>:2026-12-16"
  title     String    @db.VarChar(80)
  body      String    @db.VarChar(200)
  route     String    // allow-listed app route, e.g. "/habits/<id>"
  action    String    // allow-listed action, e.g. "check-in", "feed", "write-entry"
  entityId  String?
  createdAt DateTime  @default(now())
  readAt      DateTime?
  dismissedAt DateTime? // dismissed/deleted: hidden, kept as a dedup tombstone
  expiresAt DateTime
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@unique([userId, dedupKey])
  @@index([userId, createdAt])
}
```

- **Dedup**: `@@unique([userId, dedupKey])` + `upsert` → idempotent across reloads, tabs and
  repeated renders. Dedup keys embed the user-local day where the reminder is daily.
- **Isolation**: every query is scoped by the session `userId` in the repository; ids from the
  client are never trusted without `userId` in the `where`.
- **Target safety**: `route`/`action` are validated against an allow-list (Zod enum in
  `contracts.ts`), never free text — no open redirect.

### Generation & cadence (proposed)

`syncNotifications(userId, now)` runs inside the snapshot load, throttled to **once per 15 min
per user** (stored `lastSyncedAt` on `UserPreference`, or an in-memory LRU — decision below).
Pure rule functions in `model/rules.ts` take a snapshot and return candidate notifications:

| Kind | Trigger (proposed) | Dedup key granularity | Target |
|---|---|---|---|
| pet_care | a living pet's satiety is 0 or health < 40 | per pet per day | `/pet` · `feed` |
| pet_play | pet not played with today, after 17:00 local | per pet per day | `/pet` · `play` |
| habit_due | scheduled today, not checked in, after 12:00 local | per habit per day | `/habits/<id>` · `check-in` |
| habit_missed | scheduled yesterday, not checked in | per habit per day | `/habits/<id>` · `view` |
| todo_count | ≥1 open todo due today/overdue (one summary card) | per day | `/todos` · `view-due` |
| achievement | new `formed` verdict | per verdict (never repeats) | `/hall-of-fame` · `view` (entityId) |
| journal | no entry today, after 19:00 local | per day | `/journal` · `write-entry` |

At most **one card per kind per entity per day**; at most **~10 new cards per day** in total.

### Retention (proposed)

- **Cap 50 notifications per user**; on insert, prune oldest beyond 50 in the same transaction.
- **Expiry 14 days** (`expiresAt`); expired rows deleted during sync and excluded from reads.
- Achievements expire after 30 days (they are rare and celebratory).
- Snapshot ships at most 50 items; payload stays small (title ≤ 80, body ≤ 200 chars).

### Deep links & stale targets

Clicking a card marks it read and navigates to `route?action=<action>&ref=<entityId>`. The
destination page reads the param and focuses / opens the relevant control (check-in button,
feed panel, journal editor, todos "due" filter). Before navigating, the client resolves the
target against the store:
- entity deleted (habit archived/removed, pet gone) → card shows "This item no longer exists"
  and offers *Dismiss*; no navigation to a 404.
- already resolved (habit checked in, pet fed, entry written) → navigate to the page without
  the action and show a toast "Already done".

### Manual delete

Each card has an accessible Delete button (`aria-label="Delete notification: <title>"`);
"Clear all" deletes every visible card. Delete is optimistic in the store and rolls back with
a toast on failure. Focus moves to the next card (or the empty state) after deletion.
Delete and Clear all show a 5 s inline Undo bar.

### UI

- `NotificationButton` (client, fixed bottom-right, `env(safe-area-inset-*)` offsets, raised
  above the mobile nav and clear of existing FABs) with `aria-label="Notifications, N unread"`,
  `aria-expanded`, `aria-controls`.
- `NotificationBubble`; `role="dialog"` `aria-modal="true"`, labelled heading,
  focus moved to the heading on open, trapped; Escape / click-away / button close; focus
  returned to the button. Max height `min(70dvh, 28rem)`, `overscroll-behavior: contain`.
- Backdrop dim/blur only while open; closed state renders only the button.
- Motion via `m` from framer-motion, disabled under reduced motion.
- States: empty ("You're all caught up"), loading, failed load (retry button), list.

## Decisions (confirmed by product, PR #74 comment 7763079831)

1. **Retention**: cap 50 rows per user (tombstones included, so the table is bounded);
   expiry 14 days, achievements 30 days.
2. **Triggers**: the table above, including `habit_missed`. `pet_play` deviation: the app has no
   user "play" interaction, so `pet_play` fires when a living pet has not been fed today after
   17:00 and targets `/pet` · `visit` (focuses the pet world). `achievement` only fires for
   verdicts reviewed in the last 14 days so existing Hall-of-Fame entries do not flood the inbox.
3. **Cadence**: one sync per user per 15 min, at most 10 new cards per rolling 24 h.
4. **Throttle storage**: server memory (bounded `Map`, recorded only after a successful sync).
   Safe across instances because dedup is enforced by the unique index.
5. **Dismiss**: soft — sets `dismissedAt`; the row stays as a tombstone so the same dedup key is
   never regenerated, until it expires or is pruned.
6. **Delete**: per-card Delete and Clear all use the same soft tombstone, with a 5 s inline
   "Undo" bar in the bubble (undo clears `dismissedAt`). Failures restore the cards and show an
   inline error.
7. **Migration**: approved; additive `Notification` table only, written but **not applied**.

### Implementation notes

- User-local day/hour come from the browser (validated like todo completion days: within one
  day of server UTC, hour 0–23), falling back to the server clock.
- Notifications are not part of the store snapshot: the inbox loads them with a server action
  on mount (one call per mount), which gives a real loading/failed/retry state and keeps the
  layout snapshot unchanged. Client state lives in the inbox component.
- The bubble is a small static client component (no `next/dynamic`); bundle checked with
  `bundle:check`.
- Deep links use `?action=` and an optional `ref`; a layout-level `NotificationActionFocus`
  focuses the element marked `data-notify-action="<action>"` on the destination page.

## Risks

- Migration is High risk per AGENTS.md → human approval required.
- Generation on the request path adds latency → throttle + single batched `createMany`
  (`skipDuplicates`) + prune in one transaction.
