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
   - Why not one row whose due date advances? Completion history (`completedOn`) is needed for food and the identity "todos done" count, and caps stay simple: a series always has at most one open row.
   - Rejected: a separate completion log table. It is more schema for the same result.

3. **Caps.**
   - `model/todo-caps.ts` exports `MAX_OPEN_TODOS = 50` and `MAX_OPEN_RECURRING = 10`.
   - The repository counts inside the write transaction for create, reopen and edit-to-recurring. On breach it returns a typed `TodoCapError`, the same pattern as the habit cap.
   - Completing a recurring todo swaps one open row for another, so the count stays the same and needs no cap check.
   - Backup import skips open todos past either cap and adds them to the import's existing `skipped` count (no separate counter). Done todos are never capped.

4. **Pet food.**
   - `FOOD_PER_TODO = 1` and `MAX_TODO_FOOD_PER_DAY = 3` live in `features/pet/model/food.ts`, since the pet slice owns the economy.
   - `FoodSourceCounts` gains `todosCompleted`. `earnedFoodFrom()` adds `min(todosCompleted * FOOD_PER_TODO, MAX_TODO_FOOD_PER_DAY)`.
   - `countEarnedFoodToday()` counts `Todo` rows with `completedOn = today`.
   - Reopening clears `completedOn`, so the food is withdrawn automatically.
   - Spent food is never refunded. Like other sources, if a reopen drops "earned" below "spent", feeding is simply blocked until more is earned.

5. **Identity progress.**
   - `buildIdentityProgress()` takes an optional `todos` input and adds `todosDone` per identity, without touching `totalVotes`.
   - Identities that appear only on todos are included, the same way identities that appear only on reviews are.

6. **UI and bundle.**
   - `app/(root)/todos/page.tsx` renders `TodosView` from `@/features/todos/ui`.
   - View tabs use the existing `Tabs` primitive: List, Board, Week.
   - Board and Week are loaded with `next/dynamic`, so dnd-kit is only fetched when one of those tabs opens.
   - Drag uses `@dnd-kit/core` and `@dnd-kit/sortable`, with the keyboard sensor and live-region announcements. Every card also has a "Move to..." `Menu` as an equivalent action.
   - Motion uses `m` with `LazyMotion`, and reduced motion is honoured.
   - Rejected: Framer `Reorder`, which handles one list only, and native HTML5 drag and drop, which doesn't work on touch.

7. **Navigation.**
   - Add a "Todos" item to `components/nav/nav-items.ts`, in the sidebar but not the mobile tab bar, which is already full.
   - Use an Alt+Shift key not already taken, chosen during implementation and checked against `useNavShortcuts`.

8. **Turn into habit.**
   - It links to `/habits/new?fromTodo=<id>`, and the new-habit flow pre-fills the name and identity.
   - `createHabitAction(draft, fromTodoId?)` accepts an optional `fromTodoId`. Only after the habit is created successfully does it delete that todo (user-scoped), as a separate step rather than in the same transaction, so the habits slice does not reach into the todos repository's transaction. If the habit cap (or any other error) rejects creation, the todo is left untouched. If the todo is already gone (or not the user's), the habit still stands; the delete outcome is logged.

9. **Store.**
   - `todos: Todo[]` is added to the store snapshot, using the existing optimistic pattern.
   - Mutations: `createTodo`, `updateTodo`, `moveTodo` (status, due date, week, position), `completeTodo`, `reopenTodo` and `deleteTodo`.
   - The client checks caps to disable "Add" early, but the server is authoritative.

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
