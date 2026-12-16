## Context

- `Todo` rows: `status`, `completedOn` (YYYY-MM-DD), `generatedFromId` (unique, plain string,
  no FK), `identities[]`, `habits` via `TodoHabit` (cascade on delete).
- Snapshot loads done todos from `doneHistoryStart(today)` (30 days); older ones are paged by
  `listDoneTodos` with a `(completedOn desc, id asc)` cursor.
- Reopen (`reopenInTx`) only touches the reopened todo and its direct successor
  (`generatedFromId = id`).

## Decisions

### Cutoff
`cutoff = dateAdd(today, -RETENTION_DAYS)`; eligible rows: `status = "done" AND completedOn < cutoff`.
Strictly `<`: a todo completed exactly on the cutoff day is kept. `today` is the user's local
day key, as elsewhere.

### What is never compacted
- Any non-done todo (open recurring successors included).
- A done todo whose successor is still open **and** is the done row's direct `generatedFromId`
  target is fine to compact: the successor keeps working because nothing reads its
  `generatedFromId` except the uniqueness check. Its pointer just dangles — documented, tested.
- Rows completed on or after the cutoff.

### Reopen versus cleanup
Reopen is only offered for loaded/paged done todos, all of which are ≥ cutoff after compaction.
Compaction and reopen take the same per-user advisory lock the lifecycle repository already
uses, so a reopen of a row mid-batch either happens first (row is no longer `done`, skipped)
or after (row is gone, reopen returns `not_found`).

### Batching, idempotency, retries
Per user, loop: select up to 500 eligible ids ordered `(completedOn asc, id asc)`; in one
transaction upsert-increment summaries for those rows and delete them; commit. Because the
increment and the delete commit together, an interrupted job leaves either both or neither,
so rerunning is safe and never double-counts. Stop when a batch returns 0 rows. Every query
filters by `userId`. Trigger: a scheduled script (`scripts/`), not request path.

### Pagination stability
Compaction removes only the oldest tail, below every cursor `before` the UI can hold except
the very last page; a stale cursor then returns fewer rows / `hasMore: false`, never duplicates.

### Measuring growth (before and after)
- `SELECT count(*), pg_total_relation_size('"Todo"'), pg_total_relation_size('"TodoHabit"')`.
- Per user: `count(*) WHERE status='done' GROUP BY userId, date_trunc('month', completedOn::date)`.
- Expected bound per user ≈ open (≤ 50) + done within window + summaries (≤ series × months).
- Acceptance check: seed 3 years of daily recurring history, run compaction, assert detail row
  count ≤ window rows and summary row count = series × months beyond cutoff.

## Decisions (approved in issue #69)
1. Retention: `DONE_RETENTION_DAYS = 90` (`features/todos/model/done-retention.ts`).
2. Old titles/notes are dropped. One-off todos share the `one-off` series per month; recurring
   todos group as `repeat:<title>`. Summaries keep counts, identity counts and habit counts.
3. Notice: while rows await cleanup, Done shows a note linking to the backup in Settings.
   The backup export does not include summary rows.
4. Trigger: a manual CLI (`npm run todos:history`, read-only report by default;
   `compact --yes` to run). It is never run on requests.
