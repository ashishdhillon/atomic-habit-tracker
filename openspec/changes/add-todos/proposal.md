# Proposal

## Why

Atomicly tracks recurring habits (capped at three) and reflection, but users have no place for the one-off or chore-like tasks that support those habits ("put the book on my pillow", "book a running shoe fitting"). Those tasks end up in another app, disconnected from the habits and identities they serve. A bounded todo system that links tasks to habits and identities keeps that work inside the identity loop without diluting the three-habit focus.

## What Changes

- New **todos** feature slice (`features/todos/`) with a Prisma-backed `Todo` model, repository, server actions, Zod contracts and an optimistic client store slice.
- New **/todos** page with three views over the same data:
  - **List**: favourites first, then Overdue, Today, Upcoming, No date.
  - **Board**: To do / Doing / Done columns.
  - **Week**: Mon-Sun columns for the current week.
- Cards move between columns/days via drag and drop (new dependency: `dnd-kit`) with an accessible "Move to..." menu and keyboard fallback.
- A todo has:
  - a **title** (1-120 chars) and optional **notes** (up to 2000 chars);
  - a **status** (todo / doing / done) and a **favourite** flag;
  - an optional **due date** (rescheduling = changing it) and an optional **week allocation**;
  - an optional **time estimate** in minutes;
  - optional **recurrence**: daily, weekly on chosen weekdays, or monthly;
  - links to **one or more habits** and **one or more identities**.
- **Caps** (server-enforced):
  - at most **50 open** (not done) todos per user;
  - at most **10 of them recurring**.
- **Recurring todos are chores**:
  - completing one schedules the next occurrence;
  - no streaks and no identity votes.
  - A **"Turn into habit"** action pre-fills new-habit creation from the todo and is subject to the existing 3-active-habit cap.
- **Rewards**: each todo completed today earns **+1 pet food**, capped at **3 per day**. It counts into the existing shared food pool.
- **Integrations**:
  - The habit detail page shows "Related todos".
  - Each identity card on the `/identity` Progress tab shows a separate **"Todos done"** count. This is not mixed into habit votes.
- **Backup**: export and import include todos. Older backups without todos still import.
- **Navigation**: a new "Todos" nav item with an Alt+Shift shortcut.

## Capabilities

### New Capabilities
- `todos`: creating, editing, scheduling, completing, recurring, capping, linking and viewing personal todos, including their pet-food reward and identity/habit integration.

### Modified Capabilities
<!-- None: no existing spec under openspec/specs/ covers habits, pet food, identity or backup behaviour. Integration requirements are owned by the new `todos` capability. -->

## Impact

- **Database (high risk, approved in discussion):**
  - a new `Todo` model plus a `TodoHabit` join table, with a migration;
  - `User` and `Habit` gain back-relations.
- **Code:**
  - new `features/todos/` (model, server, actions, contracts, store, ui);
  - `app/(root)/todos/`;
  - `components/nav/nav-items.ts`;
  - `lib/types.ts` and `lib/store/` snapshot;
  - `features/pet/model/food.ts` and `features/pet/server/food.repository.ts` (new todo food source);
  - `features/reflection` identity progress;
  - habit detail UI;
  - `features/settings` backup envelope, export and import;
  - the seed in `scripts/local-db.ps1`.
- **Dependencies:** adds `@dnd-kit/core` and `@dnd-kit/sortable`, loaded only on `/todos`. The 230 KB gzip first-load budget must hold.
- **Docs:** README routes table, `AGENTS.md` feature list, `atomic-habit-architecture` and `atomic-habit-project-walkthrough` skills, and the `atomic-habit-pet-ecosystem` food economy.
