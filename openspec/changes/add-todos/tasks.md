# Tasks

## 1. Data model and pure rules

- [x] 1.1 Add the `Todo` and `TodoHabit` models and back-relations to `prisma/schema.prisma`, add the migration `<timestamp>_add_todos`, and run `npx prisma generate`. Verify `npx prisma validate` passes and the migration SQL only creates tables, FKs and indexes.
- [x] 1.2 Add the `Todo`, `TodoStatus` and `TodoRecurrence` types to `lib/types.ts`, and add `todos: []` to `lib/store/default-snapshot.ts`. Verify with `npm run typecheck`.
- [x] 1.3 Create the `features/todos/` slice skeleton (`index.ts`, `model/`, `server/`, `ui/`, `actions.ts`, `contracts.ts`, `store.ts`), registered with the feature-boundary ESLint rules. Verify `npm run lint:app` passes.
- [x] 1.4 Implement `model/recurrence.ts` (`nextDueDate`) covering daily, weekly and monthly, including month-end clamping. Verify with unit tests in `model/__tests__/recurrence.test.ts`.
- [x] 1.5 Implement `model/todo-caps.ts` (`MAX_OPEN_TODOS = 50`, `MAX_OPEN_RECURRING = 10`, `canAddOpen()`) and `model/todo-groups.ts`. The groups are List sections (favourites, overdue, today, upcoming, no date), board columns, and week columns plus the "This week" lane. Verify with unit tests.
- [x] 1.6 Add Zod schemas in `features/todos/contracts.ts`:
  - title 1-120 after trimming, notes up to 2000, estimate 1-1440;
  - recurrence requires a due date, and weekly requires at least one weekday;
  - habit and identity lists are de-duplicated.

  Do not re-export them from `index.ts`. Verify with contract unit tests.

## 2. Persistence and server actions

- [x] 2.1 Implement `server/todos.repository.ts`:
  - list, create, update, move, complete, reopen and delete, all scoped to the user;
  - check habit ownership on links;
  - enforce caps inside the transaction and return `TodoCapError`;
  - on completion, create the recurring successor (`generatedFromId`); on reopen, delete it while it is still open.

  Verify with repository unit tests using a mock Prisma client: caps, ownership, recurrence and reopen.
- [x] 2.2 Add server actions in `features/todos/actions.ts` (auth, Zod validation, logging via `lib/logger.ts`). Verify with action tests in `features/todos/__tests__/`: unauthenticated, invalid input, cap errors and the happy path.
- [x] 2.3 Load todos in `getStoreSnapshot()`: open todos plus todos done in the last 30 days. Verify with an updated snapshot test.

## 3. Client store and /todos List view

- [x] 3.1 Add the optimistic todos store slice (`createTodo`, `updateTodo`, `moveTodo`, `completeTodo`, `reopenTodo`, `deleteTodo`) with rollback on server error and a client-side cap guard. Verify with store tests.
- [x] 3.2 Build `TodoEditor`, a dialog with title, notes, favourite, due date, week, estimate, recurrence, a habit multi-select and an identity multi-select (reusing `IdentityPicker`). Show cap and limit messages. Verify with UI tests in `features/todos/ui/__tests__/`.
- [x] 3.3 Build `app/(root)/todos/page.tsx` and `TodosView`, with the List/Board/Week tabs and the List view sections (favourites, overdue, today, upcoming, no date, done). Verify with a page test covering grouping, the overdue badge and the empty state.
- [x] 3.4 Add the "Todos" nav item and a free Alt+Shift shortcut to `components/nav/nav-items.ts`. Verify with the nav and shortcut tests.

## 4. Board and Week views with drag and drop

- [x] 4.1 Add `@dnd-kit/core` and `@dnd-kit/sortable` with `npm install`. Verify that `package.json` and the lockfile update and `npm run typecheck` passes.
- [x] 4.2 Build `TodoBoard` (To do / Doing / Done) using dnd-kit with keyboard and pointer sensors and live-region announcements. Load it with `next/dynamic`. Verify with UI tests that drive the "Move to..." menu and the keyboard move.
- [x] 4.3 Build `TodoWeek` with Mon-Sun day columns and the "This week" lane; dropping on a day sets the due date. Use the same menu fallback and lazy loading. Verify with UI tests.
- [x] 4.4 Run `npm run build && npm run bundle:check`. Verify `/todos` and every other route stays under 230 KB gzip, and that dnd-kit is not in other routes' first load.

## 5. Integrations

- [x] 5.1 In the pet slice, add `FOOD_PER_TODO`, `MAX_TODO_FOOD_PER_DAY`, `todosCompleted` in `earnedFoodFrom()`, and the `countEarnedFoodToday()` todo count. Update the `atomic-habit-pet-ecosystem` skill's food economy. Verify with food model and repository tests (under, at and over the cap; reopen withdraws).
- [x] 5.2 Extend `buildIdentityProgress()` with `todosDone`, and show "N todos done" on `IdentityProgress` cards. Verify with model and identity page tests showing the vote totals unchanged.
- [x] 5.3 Add a "Related todos" section to the habit detail page. Verify with a habit detail UI test.
- [x] 5.4 Add "Turn into habit" for recurring todos: `/habits/new?fromTodo=<id>` pre-fill, and `fromTodoId` on `createHabitAction`, which deletes the todo after the habit is created. Verify with tests for both cases, under the habit cap and at it.
- [x] 5.5 Add todos to backup: envelope (default `[]`), export and import, skipping past the caps and counting the skipped rows. Verify with backup envelope, export and import tests, including an older backup without todos.
- [x] 5.6 Seed sample todos in `scripts/local-db.ps1`. Verify that `npm run db:setup` seeds them locally.

## 6. Docs and final gate

- [ ] 6.1 Update the docs:
  - the README routes table;
  - the `AGENTS.md` feature list;
  - the `atomic-habit-architecture` and `atomic-habit-project-walkthrough` skills.

  Verify with `npm run agents:validate`.
- [ ] 6.2 Add an e2e journey in `e2e/`: create a todo, link a habit, move it on the Board, complete it, and see food plus "todos done". Verify it passes in the PR preview Playwright job.
- [ ] 6.3 Run the full gate: `npm exec vitest run`, `npm run typecheck`, `npm run lint:app`, `npm run build && npm run bundle:check`. Verify every command passes.

## Workflow follow-up

- Reconfirm migration approval in the PR description (high-risk area).
- Archive the change with `openspec-archive-change` after the PR merges.
