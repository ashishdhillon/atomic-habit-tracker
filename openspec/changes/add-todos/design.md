# Design

## Context

- Business code lives in feature slices (ADR-0001). Cross-feature imports go only through `@/features/<name>`, `/actions`, `/server`, `/store`, `/contracts` or `/ui`. `model/` has no React, Prisma or I/O.
- Data flow:
  - Prisma repositories feed `getStoreSnapshot()` in `app/(root)/layout.tsx`.
  - The client store (`lib/store/`) is an optimistic cache around server actions.
- Existing caps are enforced in repositories. Habits use `MAX_ACTIVE_HABITS` in `features/habits/model/habit-cap.ts`, enforced in `habits.repository.ts`.
- Dates are `YYYY-MM-DD` day keys from the client (`todayKey()`), the same as check-ins.
- Pet food is computed in two places:
  - `earnedFoodFrom()` in `features/pet/model/food.ts`;
  - `countEarnedFoodToday()` in `features/pet/server/food.repository.ts`.
- Identity Progress is computed by `buildIdentityProgress()` in `features/reflection/model/identity-progress.ts`.
- Weekly reviews already store identity labels as `String[]`.
- Each route has a 230 KB gzip first-load budget (`npm run bundle:check`).

## Goals / Non-Goals

**Goals:**
- One `todos` slice that owns todo rules. Other features consume small pure helpers or counts from it.
- Caps and recurrence are correct on the server; the client only mirrors them optimistically.
- `/todos` stays within the bundle budget, and dnd-kit is not loaded on other routes.

**Non-Goals:**
- Reminders and notifications, sub-tasks and checklists, sharing, tags and priorities beyond favourite, time tracking or timers. The estimate is a label only.
- Streaks or votes for todos.
- A dedicated `/api/v1/todos` REST route. Server actions are enough; a route can come later.

## Decisions

1. **Schema**

   ```prisma
   model Todo {
     id               String   @id @default(cuid())
     userId           String
     title            String   @db.VarChar(120)
     notes            String   @default("") @db.VarChar(2000)
     status           String   @default("todo")   // todo | doing | done
     favorite         Boolean  @default(false)
     dueDate          String?                     // YYYY-MM-DD
     weekOf           String?                     // Monday YYYY-MM-DD
     estimateMinutes  Int?
     recurrence       Json?                       // see below
     completedOn      String?                     // YYYY-MM-DD, set when done
     generatedFromId  String?  @unique            // previous occurrence in a series
     identities       String[] @default([])
     position         Int      @default(0)        // order within a column
     createdAt / updatedAt
     habits           TodoHabit[]
     @@index([userId, status])
   }
   model TodoHabit { todoId, habitId, @@id([todoId, habitId]), both onDelete: Cascade }
   ```

   - `status` is a string checked by Zod, which matches how `Habit` stores enums. This avoids a Postgres enum migration whenever a status is added later.
   - Habits use a join table because they are real foreign keys: cascades must remove links, and ownership must be checked.
   - Identities are free labels, as in `WeeklyReview.identities`, so `String[]` reuses that pattern.

2. **Recurrence = one row per occurrence.**
   - Shape: `recurrence = { kind: "daily" } | { kind: "weekly", weekdays: number[] } | { kind: "monthly", day: 1..31 }`.
   - Completing an occurrence inserts its successor with `generatedFromId = <completed id>` in the same transaction. The pure function `nextDueDate(recurrence, fromDueDate)` in `model/recurrence.ts` computes the next date. Monthly dates clamp to the month's last day.
   - Reopening deletes the successor, found by `generatedFromId`, if it is still open.
   - A successor is created only on a real open-to-done transition. Completing (or moving to Done) a todo that is already done returns its existing successor, if any, and never recreates one the user deleted.
   - Why not one row whose due date advances? Completion history (`completedOn`) is needed for food and the identity "todos done" count, and caps stay simple: a series always has at most one open row.
   - Rejected: a separate completion log table. It is more schema for the same result.

3. **Caps.**
   - `model/todo-caps.ts` exports `MAX_OPEN_TODOS = 50` and `MAX_OPEN_RECURRING = 10`.
   - The repository counts inside the write transaction for create, reopen, edit-to-recurring and moves out of Done. On breach it returns a typed `TodoCapError`, the same pattern as the habit cap.
   - Each of those transactions (plus complete, and the backup import's todo transaction) first takes a per-user Postgres advisory lock, `lockUserTodos(tx, userId)` (`pg_advisory_xact_lock(hashtext(userId))`), so two concurrent writes cannot both read 49 and pass the cap.
   - The client's early check does not count a reopened todo's still-open successor, since the server deletes it in the same write.
   - Completing a recurring todo swaps one open row for another, so the count stays the same and needs no cap check.
   - Backup import skips open todos past either cap and adds them to the import's existing `skipped` count (no separate counter). Done todos are never capped.

4. **Pet food.**
   - `FOOD_PER_TODO = 1` and `MAX_TODO_FOOD_PER_DAY = 3` live in `features/pet/model/food.ts`, since the pet slice owns the economy.
   - `FoodSourceCounts` gains `todosCompleted`. `earnedFoodFrom()` adds `min(todosCompleted * FOOD_PER_TODO, MAX_TODO_FOOD_PER_DAY)`.
   - `countEarnedFoodToday()` counts `Todo` rows with `completedOn = today`.
   - Reopening clears `completedOn`, so the food is withdrawn automatically.
   - Spent food is never refunded. Like other sources, if a reopen drops "earned" below "spent", feeding is simply blocked until more is earned.
   - Feeding the pet checks food against the same day as todo completions: the browser's `dateKey`, accepted by the shared `userDayKey()` helper (`lib/server/user-day.ts`) only within one day of the server's UTC today.
   - The page snapshot loads feeds used for each of those three possible days in one query (`petFeedsUsedByDay`); the browser picks the count for its own day (0 if absent), so the food pool shown matches what feeding will accept.
    - Every food source is counted for that same selected day. Weekly reviews have no day of their own, so each earns food only on the UTC date it was first saved (`reviewFoodDayKey(createdAt)`); one review can therefore never be spent on yesterday, today and tomorrow, and editing it never earns again. Trade-off: in far-off time zones a review may land on the neighbouring local day.

5. **Identity progress.**
   - `buildIdentityProgress()` takes an optional `todos` input and adds `todosDone` per identity, without touching `totalVotes`.
   - Identities that appear only on todos are included, the same way identities that appear only on reviews are.
   - The snapshot only loads done todos from the last 30 days, so it also carries `olderTodoIdentityCounts` (done todos completed before that window, counted per identity label) and the window start. `buildIdentityProgress()` counts every loaded done todo plus these counts, so totals stay all-time.
   - The counts only ever describe todos that are not loaded. When "Load older" brings todos in, the store subtracts their identities from the counts, so each done todo is counted exactly once and later reopens, deletes or identity edits on it change the totals.

6. **UI and bundle.**
   - `app/(root)/todos/page.tsx` renders `TodosView` from `@/features/todos/ui`.
   - View tabs use the existing `Tabs` primitive: List, Board, Week.
   - Board and Week are loaded with `next/dynamic`, so dnd-kit is only fetched when one of those tabs opens.
   - Drag uses `@dnd-kit/core` and `@dnd-kit/sortable`, with the keyboard sensor and live-region announcements. Every card also has a "Move to..." `Menu` as an equivalent action.
   - Motion uses `m` with `LazyMotion`, and reduced motion is honoured.
   - Rejected: Framer `Reorder`, which handles one list only, and native HTML5 drag and drop, which doesn't work on touch.

7. **Navigation.**
   - Add a "Todos" item to `components/nav/nav-items.ts`, in the sidebar but not the mobile tab bar, which is already full.
   - On small screens (no sidebar) the mobile top bar shows a "Todos" icon link next to "New habit", so `/todos` is always reachable.
   - Use an Alt+Shift key not already taken, chosen during implementation and checked against `useNavShortcuts`.

8. **Turn into habit.**
   - It links to `/habits/new?fromTodo=<id>`, and the new-habit flow pre-fills the name and identity.
   - `createHabitAction(draft, fromTodoId?)` accepts an optional `fromTodoId`. Only after the habit is created successfully does it delete that todo (user-scoped), as a separate step rather than in the same transaction, so the habits slice does not reach into the todos repository's transaction. If the habit cap (or any other error) rejects creation, the todo is left untouched. If the todo is already gone (or not the user's), the habit still stands; the delete outcome is logged.
   - If deleting the todo throws after the habit is saved, the error is logged as a warning and the action still returns the created habit with `promotedTodoRemoved: false`; the client then keeps the todo in its list.

9. **Store.**
   - `todos: Todo[]` is added to the store snapshot, using the existing optimistic pattern.
   - Mutations: `createTodo`, `updateTodo`, `moveTodo` (status, due date, week, position), `completeTodo`, `reopenTodo` and `deleteTodo`.
   - The client checks caps to disable "Add" early, but the server is authoritative.
   - Writes to the same todo (including delete) are queued one after another. The store remembers the last server-confirmed version of each todo; a failed write falls back to that version with any still-queued later changes re-applied, and a successful write does not overwrite a newer pending change. Each write owns only the fields it changes (an edit owns the fields it sends; complete/reopen own status and completion day; a move owns the status, position and dates it sets), so a late answer or an undo touches only those fields and never wipes out a newer saved drag order.
   - Complete and move send the browser's local day (`dateKey`). The server uses it for `completedOn` only when it is a real date within one day of the server's UTC today; otherwise it uses its own day.
   - Ordering: after a drag or "Move to..." the client computes the target column's full order and calls `reorderTodosAction(ids)` (at most 60 ids, deduplicated). One transaction sets `position = index` for exactly those ids owned by the user, so integer positions never collide.
    - All placements (moves and reorders) run one at a time through a single store-level queue. Each one computes the column order to save when it runs, from the latest on-screen order, so a quick second drag is never overwritten by an earlier, slower one. The screen updates immediately on drop; a failure restores the last saved positions of that placement's cards, except cards a later waiting placement also covers (it saves the on-screen order, or restores them itself if it fails). A column move counts as saved as soon as the server accepts it, even if its reorder then fails. Each placement reserves its cards' turns in the per-todo queue when the drop is made, so a later tick, edit or delete of those cards is saved after it; a placement may wait for earlier per-todo writes, but per-todo writes never wait on the placement queue itself. Placement and per-todo writes share one map of server-saved positions, so a failed delete puts the card back at its saved place, not at an unsaved drag position.
   - Only open cards are reordered by hand (bounded by the 50 open cap). Done is always sorted by `completedOn` desc, then `updatedAt` desc; dropping a card into Done only completes it, and dragging within Done does nothing.
    - Week columns follow the same rule: open cards first in manual order, then done cards by `completedOn` desc. An open card dropped among or after the done cards lands at the end of the open cards, and only open ids are reordered.
   - Older history: the Done section has a "Load older" button that calls `listDoneTodosAction({ before, limit })` (default the 30-day cutoff, 30 per page, max 50), ordered by `completedOn` desc then id, with a keyset cursor. Results are merged into the store, deduplicated by id.
10. **Backups.**
   - The backup todo schema reuses the todos contract checks: real calendar dates, a Monday `weekOf`, and a due date required for recurrence.
   - A done todo must carry `completedOn`; otherwise the file is invalid (it would import with no day and vanish from history). Open todos are imported with `completedOn` cleared.
   - A restored `generatedFromId` is kept only when it points to the user's own todo (already in the database or restored in the same import); otherwise it is cleared, so a crafted backup cannot block another user's series.
   - Every todo write is limited to the importing user: updates use `updateMany({ id, userId })`, and a create uses `createMany({ skipDuplicates: true })`, so an id taken by another account at the same moment is skipped (counted in `skipped`) rather than overwritten. A duplicate-id error is avoided rather than caught, because it would abort the Postgres transaction. Habit links are replaced only after the user's own write succeeded, and series links are set afterwards, only to predecessors that really were saved for the user.
   - Editing a todo validates only newly added habit links; existing links, even to archived habits, may stay.

## Risks / Trade-offs

- **[Bundle size]** dnd-kit could push `/todos` over 230 KB.
  - Mitigation: lazy-load Board and Week, and run `npm run bundle:check` in the gate.
  - Fallback: ship the "Move to..." menu only.
- **[Large single change]** The change touches seven areas.
  - Mitigation: order tasks so each group leaves the app building and tested, and commit per group.
- **[Recurrence edge cases]** These include month-end, weekly with no weekdays, and reopening twice.
  - Mitigation: pure `nextDueDate`, Zod requiring at least one weekday, and unit tests for each case.
- **[Food gaming]** Splitting one task into many is limited by the cap of 3 food a day.
- **[Snapshot size]** Up to 50 open todos plus done history. The snapshot loads open todos plus those done in the last 30 days, and older done todos load on demand in the Done section.

## Migration Plan

1. Add a Prisma migration `<timestamp>_add_todos` that creates `Todo` and `TodoHabit` with FKs and indexes. It is additive only, so there is no data backfill.
2. Deploy with `prisma migrate deploy`. The PR preview pipeline runs the migrate job.
3. Rollback: revert the app commit. The tables are additive, so older code ignores them. Drop them only with a follow-up migration.
4. This is a high-risk area under AGENTS.md. The user approved the migration during exploration; reconfirm it in the PR.

## Open Questions

- Which Alt+Shift key the Todos nav item uses (implementation detail; must not collide).
- Whether the Today page later shows a "Due today" todo strip. Out of scope here; could be a follow-up change.
