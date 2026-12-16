## Why

Completed todos are never removed. Every tick of a recurring todo writes a new `Todo` row
(the done occurrence stays, a successor is generated), so a daily todo adds ~365 rows a year
per user, with `TodoHabit` link rows on top. "Load older" (`listDoneTodos`, 30-day snapshot
window) only limits what the UI renders; it does not limit what Postgres stores. Primary
storage per user grows without bound.

**Status: approved (issue #69).** Option B with a **90-day** window of detailed done rows,
an in-app notice pointing at the backup before the first cleanup, and an additive
`TodoDoneSummary` migration. The migration is written but **not applied**; a human applies it
after review, then runs `npm run todos:history -- compact --yes`.

## Options compared

| | A. Retention / purge | B. Archive / compaction (recommended) |
|---|---|---|
| What happens to old done rows | Deleted after N days | Done rows older than the cutoff are folded into one small per-user, per-month, per-series summary row, then the detail rows are deleted |
| What bounds primary storage | Rows ≤ recent window | Detail rows ≤ recent window; summary rows grow by at most one per series per month (tiny, fixed width) |
| History kept | Only the window | Window in full; older history as counts (per month, per identity, per habit, per recurring series) |
| Recoverable | No (only via earlier backup export) | Counts yes; titles/notes of old one-off todos no (export before cutoff keeps them) |
| Identity all-time totals | Silently drop | Preserved (sum of summaries + live rows) |
| What users see | "Load older" ends at the cutoff | "Load older" ends at the cutoff, then a "Earlier: N todos done per month" summary list |

Plain purge is simpler but breaks the identity page's all-time totals
(`countOlderDoneTodosByIdentity`), which the product already promises. Compaction keeps those
totals while still bounding the large table, so it is the recommendation.

A pure "archive table" (move rows to `TodoArchive`) was rejected: it moves rows but does not
bound total primary storage, which is what the issue asks for.

## What Changes (after approval)

- New `TodoDoneSummary` model (userId, month `YYYY-MM`, seriesKey, title, count, identity
  counts JSON, habit ids) — requires a Prisma migration (**high risk, needs approval**).
- Retention cutoff: done todos with `completedOn` older than **365 days** (proposed; product
  to confirm) are compacted. The 30-day snapshot window and "Load older" pagination are
  unchanged inside the retained year.
- A user-scoped, batched, idempotent compaction job (see design.md).
- Identity totals read summaries + live rows.
- Backup export documents that pre-cutoff detail is summary-only; users can export before.

## Impact

- `prisma/schema.prisma` (+ migration), `features/todos/server/` (new compaction repository,
  `todo-history.repository.ts` totals), identity UI summary line, backup docs, tests.
- No change to open todos, recurring successors, caps or reopen behaviour.
