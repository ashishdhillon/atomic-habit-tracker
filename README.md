# Atomicly Habit Tracker

Atomicly is a habit tracking app inspired by Atomic Habits. It helps users design small habits, check them in daily, reflect on patterns, and track identity votes over time.

The app is implemented with Next.js 16.2, React 19, TypeScript, Tailwind CSS 4, Framer Motion, Prisma, Auth.js, PostgreSQL, and the App Router. Authenticated habit, reflection, lesson, identity, and preference data is loaded from the backend and written through server actions or `/api/v1` route handlers.

## Features

- Today dashboard showing only undone habits scheduled for today, with completion stats, streaks, mood check-in, toast feedback, and habit search.
- Habit library with All / Done / Upcoming tabs, check/undo circles, streaks, 30-day progress, and habit search.
- Habit detail pages with history wall, notes, contracts, editable habit-loop fields, and back-button navigation.
- New habit builder using an inline Mad-Libs implementation intention sentence with schedule presets and time-block selection. A user may keep at most **3 active habits** at a time; inducting a habit into the Hall of Fame (or archiving it) frees a slot, and a reusable `HelpTip` explains the rule at the point of creation.
- Analytics with schedule-aware adherence stats, completion trend chart, weekday bars, and leaderboard. Metrics evaluate progress against scheduled days only, and bonus completions on unscheduled days are counted positively.
- Journal, weekly review, identity ledger, settings, onboarding, and Hall of Fame flows.
- Backend persistence for habits, journal entries, identity, completed lessons, formation verdicts, and user preferences, with local mirroring only for immediate appearance/onboarding UI.

## Routes

| Route | Screen |
| --- | --- |
| `/` | Today |
| `/habits` | All habits |
| `/habits/new` | Create habit |
| `/habits/[id]` | Habit detail |
| `/analytics` | Analytics |
| `/journal` | Journal |
| `/review` | Weekly review (identity step is a multi-select of habit identities) |
| `/hall-of-fame` | 66-day habit formation review |
| `/todos` | Todos — one-off and repeating tasks linked to habits and identities, in List, Board and Week views |
| `/pet` | Pet Ecosystem — adopt, feed, and evolve procedural pixel pets by completing habits |
| `/identity` | Identity statement and vote ledger; Progress tab per identity (habits, 8-week votes, linked reviews) |
| `/settings` | Account, appearance, and data controls |
| `/reflect` | Reflect hub — redirects to `/journal` (tabs: Journal \| Weekly review) |
| `/insights` | Insights hub — redirects to `/analytics` (tabs: Analytics \| Hall of Fame) |

Navigation (ADR-0003): a 240px sidebar on desktop (≥1024px) with Today, Habits, Todos, Reflect, Insights, Pet, Settings and a "New habit" button; below 1024px a top bar (section title, New habit, avatar → Settings) plus a fixed bottom tab bar (Today, Habits, Reflect, Insights, Pet). Identity is the third Insights tab (Analytics | Hall of Fame | Identity) and is also linked from Settings. Keyboard shortcuts use **Alt+Shift**+key: T, H, N, D (Todos), R, I, P, `,` (plus J, W, A, F for individual pages); they are ignored while typing in a field. Nav code lives in `components/nav/` (`nav-items.ts` is the single source of truth for items and shortcuts).

## Quick Start With Docker

Prerequisites:

- Node.js 26 (current LTS) or newer — enforced by the `engines` field in `package.json`.
- Docker Desktop or a compatible Docker engine.
- PowerShell 7 or Windows PowerShell.

Install dependencies:

```bash
npm install
```

Create a local environment file if you do not already have one:

```powershell
Copy-Item .env.example .env
```

Start local PostgreSQL in Docker, apply migrations, and seed the development account:

```powershell
npm run db:setup
```

Run the development server:

```powershell
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

The local Docker database seeds a development account:

- Email: `dev@atomicly.local`
- Password: `Atomicly1!`

The local PostgreSQL container binds to host port `55432` to avoid conflicts with any PostgreSQL service already using `5432`.

## Local Database Scripts

The project includes a PowerShell database helper at `scripts/local-db.ps1`. It only runs destructive data operations against the local Docker database URL on `localhost:55432`.

Common commands:

```powershell
.\scripts\local-db.ps1 setup
.\scripts\local-db.ps1 migrate-deploy
.\scripts\local-db.ps1 migrate-dev -MigrationName add-example-field
.\scripts\local-db.ps1 seed
.\scripts\local-db.ps1 clean
.\scripts\local-db.ps1 reset
.\scripts\local-db.ps1 random-data -Users 5 -HabitsPerUser 8 -Days 45
.\scripts\local-db.ps1 randomize -CleanFirst -Force -Users 5 -HabitsPerUser 8 -Days 45
.\scripts\local-db.ps1 fake-history -CleanFirst -Force -Users 3 -HabitsPerUser 8 -Days 120
```

Equivalent npm shortcuts:

```powershell
npm run db:local
npm run db:clean
npm run db:random -- -Users 5 -HabitsPerUser 8 -Days 45
npm run db:fake-history -- -Users 3 -HabitsPerUser 8 -Days 120
```

Use the direct PowerShell command, not `npm run`, when passing switch flags such as `-CleanFirst` or `-Force`.

Script actions:

| Action | Purpose |
| --- | --- |
| `up` | Start the local PostgreSQL container. |
| `down` | Stop the Docker Compose stack. |
| `logs` | Tail local PostgreSQL logs. |
| `setup` | Start PostgreSQL, apply committed migrations, and seed the dev user. |
| `clean` | Delete all local app data after confirmation. Use `-Force` to skip the prompt. |
| `reset` | Recreate the Docker volume, apply migrations, and seed the dev user. |
| `migrate-dev` | Create/apply a new local Prisma migration. Pass `-MigrationName <name>`. |
| `migrate-deploy` | Apply committed migrations to the local database. |
| `seed` | Run `prisma/seed.ts`. |
| `random-data`, `randomize`, `randomize-data` | Generate demo users, habits, check-ins, journal entries, reviews, lessons, and formation verdicts. Use `-CleanFirst -Force` for a fresh randomized local dataset. |
| `fake-history`, `history-data` | Generate richer historical users with past habits, notes, check-ins, journals, weekly reviews, lesson progress, and formation verdicts for analytics/history testing. |

## Validation

Run a focused test file while iterating:

```bash
npm exec vitest run path/to/file.test.ts
```

Run the full deterministic unit/integration suite. This suite is designed to run without Docker, Kubernetes, network access, seeded data, or a live database:

```bash
npm exec vitest run
```

Run TypeScript and scoped linting:

```bash
npm run typecheck
npm run lint:app
```

Run a production build, then check every route's first-load JS against the 230 KB (gzipped) budget (`scripts/measure-bundle.mjs`; `npm run bundle:report` prints sizes without failing):

```bash
npm run build
npm run bundle:check
```

Run the Playwright end-to-end suite (needs a migrated, seeded local database; it starts `npm run dev` itself). Set `RATE_LIMIT_DISABLED=true` in the dev server's environment if repeated logins trip the in-process rate limiter:

```bash
npm run test:e2e
```

GitHub Actions (`.github/workflows/ci-cd.yml`, which runs typecheck, `lint:app`, tests, build and `bundle:check`) is currently disabled at the repository level on purpose, so run these checks locally before pushing.

Validate the local Kubernetes overlay without applying it to a cluster:

```powershell
kubectl kustomize k8s/local
```

Optional environment-dependent smoke checks:

- `npm run db:setup` starts the local Docker PostgreSQL database, applies migrations, and seeds the dev account.
- `kubectl apply -k k8s/local` applies the local Kubernetes overlay to Docker Desktop Kubernetes.
- `kubectl -n atomicly-local wait --for=condition=complete job/atomicly-migrate --timeout=120s` verifies the migration job against the host Docker PostgreSQL database.
- `kubectl -n atomicly-local rollout status deployment/atomicly-web` verifies the local Kubernetes web rollout.

The broad `npm run lint` command may include generated or reference files. Prefer `npm run lint:app` when validating app changes.

## AI Agents & Skills

`AGENTS.md` is the canonical instruction file for all AI agents; project skills live in `.agents/skills/` and path-scoped rules in `.github/instructions/`. Run `npm run agents:validate` after editing any of them. `npm install` enables a pre-push hook (`scripts/git-hooks/pre-push`) that runs agents:validate, typecheck, lint and tests. See ADR-0004 (`docs/architecture/adr/0004-agent-skill-architecture.md`).

## Local Kubernetes Deployment

The repo includes a Docker Desktop-friendly Kubernetes overlay in `k8s/local/`. The current overlay defines:

| File | Resource |
| --- | --- |
| `namespace.yaml` | `atomicly-local` namespace |
| `secrets.yaml` | `atomicly-secrets` with `DATABASE_URL` and `AUTH_SECRET` |
| `migrate-job.yaml` | one-shot Prisma migration `Job` using `atomicly-migrator:local` |
| `app.yaml` | `atomicly-web` `Deployment` and NodePort `Service` |
| `kustomization.yaml` | local overlay resource list |

Kubernetes does not run PostgreSQL. The app and migration job use the local Docker Compose PostgreSQL container on the host at `host.docker.internal:55432`.

Prerequisites:

- Docker Desktop with Kubernetes enabled.
- `kubectl` configured to use the Docker Desktop context.
- Docker image builds running against the same Docker Desktop engine as the cluster.

Check the Kubernetes context:

```powershell
kubectl config get-contexts
kubectl config use-context docker-desktop
kubectl get nodes
```

Build the local images:

```powershell
docker build `
  --target runner `
  --build-arg NEXT_PUBLIC_APP_URL=http://localhost:30080 `
  --build-arg DEPLOYMENT_VERSION=local `
  -t atomicly:local .

docker build `
  --target migrator `
  -t atomicly-migrator:local .
```

Or run the full local Kubernetes deployment flow:

```powershell
npm run deploy:kube
```

Start the local Docker PostgreSQL database that the Kubernetes pods will use:

```powershell
npm run db:up
```

Apply the local Kubernetes resources:

```powershell
kubectl apply -k k8s/local
```

Wait for the migration job and app deployment:

```powershell
kubectl -n atomicly-local wait --for=condition=complete job/atomicly-migrate --timeout=120s
kubectl -n atomicly-local rollout status deployment/atomicly-web
```

Open the app:

```powershell
Start-Process http://localhost:30080
```

For local Kubernetes testing, register a new account through the UI. The Kubernetes migration job applies schema only; it does not seed the development user because `prisma/seed.ts` is intentionally blocked in production mode.

Useful inspection commands:

```powershell
kubectl -n atomicly-local get pods,svc,jobs
kubectl -n atomicly-local logs deployment/atomicly-web
kubectl -n atomicly-local logs job/atomicly-migrate
kubectl -n atomicly-local describe pod -l app.kubernetes.io/name=atomicly-web
```

Rebuild and restart the app after code changes:

```powershell
docker build `
  --target runner `
  --build-arg NEXT_PUBLIC_APP_URL=http://localhost:30080 `
  --build-arg DEPLOYMENT_VERSION=local `
  -t atomicly:local .

kubectl -n atomicly-local rollout restart deployment/atomicly-web
kubectl -n atomicly-local rollout status deployment/atomicly-web
```

Equivalent npm shortcuts:

```powershell
npm run kube:update
npm run kube:restart
npm run kube:stop
npm run kube:cleanup
```

If migrations changed, rebuild and rerun the migrator:

```powershell
docker build --target migrator -t atomicly-migrator:local .
kubectl -n atomicly-local delete job atomicly-migrate --ignore-not-found
kubectl apply -f k8s/local/migrate-job.yaml
kubectl -n atomicly-local wait --for=condition=complete job/atomicly-migrate --timeout=120s
```

Clean up the local deployment:

```powershell
kubectl delete -k k8s/local
```

Notes:

- `k8s/local/secrets.yaml` contains local-only sample secrets. Replace them before adapting these manifests for a shared or production cluster.
- Run `npm run db:up` before applying the overlay or rerunning the migration job.
- The app manifest uses `imagePullPolicy: Never`, so the cluster uses the images built locally as `atomicly:local` and `atomicly-migrator:local`.
- The app is exposed at `http://localhost:30080` through NodePort `30080`.
- Readiness and liveness probes call `/api/healthz`.
- The default app replica count is `1`. Before scaling horizontally, configure a stable `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` at build time and add shared cache coordination for Next.js revalidation/cache behavior.
- `NEXT_PUBLIC_APP_URL` is inlined at build time by Next.js, so build the image with the public URL users will open.

## Project Structure

- `app/`: Next.js App Router routes and layouts. Route files are thin: they compose UI from `features/*/ui`.
- `app/(root)/`: shared app shell (sidebar / mobile bars) and all app screens.
- `app/styles/`: modular global stylesheet partials (see "Styles & Design Tokens" below).
- `app/globals.css`: thin entry point that `@import`s the modular partials in cascade order.
- `features/<name>/`: feature slices (`habits`, `stacks`, `reflection`, `settings`, `pet`) — `model/` pure domain logic, `server/` Prisma repositories, `ui/` components + CSS Modules, `store.ts` client cache slice, `actions.ts` server actions, `contracts.ts` Zod schemas. Other code imports a feature only through `@/features/<name>` and its `/actions`, `/server`, `/store`, `/contracts`, `/ui` entry points (enforced by `eslint.config.mjs`; see ADR-0001).
- `components/`: app-shell and shared cross-feature client components (`StoreProvider`, `Toast`, `Modal`, `AuthForm`, onboarding, `HelpTip`, `LineChart`, `ContractSheet`, `NotesManager`, ...). Each non-trivial component has a co-located `Component.module.css`. For example, `components/PasswordInput.tsx` is the shared password field with a built-in show/hide visibility toggle, used by the auth forms and the Settings change-password form.
- `components/ui/`: design-system primitives (import from `@/components/ui`).
- `components/nav/`: sidebar, mobile top/tab bars, hub section tabs, keyboard shortcuts.
- `components/motion/`: Framer Motion primitives and the `LazyMotion` `MotionProvider`.
- `lib/`: shared kernel — types, helpers, date keys, logger, auth/db/security helpers, `lib/store/` (store composition + `optimistic()`), `lib/server/store-snapshot.ts`, auth actions/contracts/user repository, and unit tests.
- `scripts/`: local automation helpers, including Docker/PostgreSQL database management.
- `k8s/local/`: local Docker Desktop Kubernetes overlay for the app deployment and migration job.
- `reference_ui/`: original reference implementation used during the port.
- `Dockerfile`: multi-stage container build with `runner` and `migrator` targets.
- `docs/architecture/backend-auth-mobile.md`: backend, auth, database, and deployment architecture notes.
- `docs/architecture/security.md`: security architecture — threat model, app + infra controls (CSP, rate limiting, timing-safe auth, Front Door WAF, origin lockdown, Postgres TLS), and residual risks.
- `docs/architecture/adr/`: architecture decision records (0001 modular monolith, 0002 client state, 0003 calm-minimal design system).
- `design-system/atomicly/MASTER.md`: design-system source of truth (palette, type, spacing, a11y bar).
- `openspec/changes/`: active OpenSpec changes.
- `openspec/changes/archive/`: archived OpenSpec changes (the password-visibility and password-change-session work).
- `openspec/specs/`: canonical specs promoted from archived changes.
- `.agents/skills/`: project-local skills shared by all agents.

## Styles & Design Tokens

The styling layer is intentionally modular. There is **no monolithic global stylesheet** and **no inline `style={{...}}` for static layout or colour values**.

| Layer | Location | Purpose |
| --- | --- | --- |
| Design tokens | `app/styles/tokens.css` | Calm semantic tokens from `design-system/atomicly/MASTER.md` (colour, type scale, spacing, radius, shadow, motion); light on `:root`, dark on `[data-theme="dark"]`; accent derived from `--accent-hue` (OKLCH); legacy variable names aliased. |
| Element baseline | `app/styles/base.css` | Reset, `<body>` baseline, global `:focus-visible` ring, scrollbar styling. |
| Typography | `app/styles/typography.css` | `.h1`/`.h2`/`.h3`, `.lede`, `.markdown-body`, text helpers. |
| App shell | `app/styles/layout.css` | `.app` grid, `.main`, `.page-header` (nav styles live in `components/nav/*.module.css`). |
| Component classes | `app/styles/components.css` | `.card`, `.btn`, `.input`, `.chip`, `.habit-row`, `.loop`, `.principle-*`, `.stack-*`, etc. |
| Animations | `app/styles/animations.css` | `@keyframes` + animation utility classes (`.fade-up`, `.skeleton`, `page-enter`, and the `.motion-unavailable` fallback). |
| Responsive | `app/styles/responsive.css` | Mobile (`max-width: 900px`), below-desktop (`max-width: 1023px`) and small-desktop (`1024–1180px`) page-content overrides. |
| Per-component | `components/**/*.module.css`, `features/*/ui/**/*.module.css` | Locally-scoped CSS Module next to the component. |
| Per-page | `features/*/ui/**/*.module.css` | Page views live in the feature's `ui/` folder; the `app/(root)/*/page.tsx` route files are thin and carry no styles. |

`app/globals.css` is a thin entry file that `@import`s the partials in cascade order (Tailwind preflight → tokens → base → typography → layout → components → animations → responsive).

**Themes.** Atomicly has two themes, Light and Dark (ADR-0003). `lib/themes.ts` lists them and maps the retired decorative themes (Glass/Fairy → Light, Neon/Starlight → Dark) so users who picked one keep a sensible look. The theme persists server-side via the `theme` preference and is mirrored to `localStorage` (`atomicly:theme`, `atomicly:accent`); the legacy `atomicly:theme-variant` key is read once, mapped, saved and deleted by `components/AppearanceSync.tsx`. A pre-hydration inline script in `app/layout.tsx` applies the stored theme and `--accent-hue` before paint to avoid a flash. Typography is Plus Jakarta Sans only (`next/font/google`, exposed as `--font-jakarta`). Reusable primitives (Button, IconButton, Card, Field/Input/TextArea/Select, Switch, Tabs, RouteTabs, EmptyState, Skeleton, Badge, ProgressRing, PageHeader) live in `components/ui/` and are imported from `@/components/ui`.

**Pet Ecosystem.** The `/pet` tab is a procedural, evolving, mortal Tamagotchi world. Instead of a fixed roster, every creature is generated deterministically from a genome — a random `seed` plus the `temperament` the user picks at adoption — so two players who both choose "Fiery" still get visibly different pets. The pure engine lives under `features/pet/model/`: `genome.ts` (seeded PRNG + temperaments), `sprite.ts` (bilateral-symmetry pixel-art generator), `evolution.ts` (egg → hatchling → juvenile → adult → elder stages that reveal new seed-derived features), `simulation.ts` (real-time satiety/health decay with **permanent death**), `mood.ts` (mood + Framer Motion idle animation), `food.ts` (the food economy), and `age.ts` (friendly age labels). Pets are persisted in PostgreSQL (`Pet` + `PetFeedLog` models) through `features/pet/server/` (`pets.repository.ts`, `food.repository.ts`), mutated via `features/pet/actions.ts`, and loaded by `getStoreSnapshot` (`lib/server/store-snapshot.ts`). Each card shows the pet's **age** and **lifetime feeds**, and a **Release** button (with a confirm prompt) removes any pet.

Rules that make raising a pet meaningful:

- **Feed power.** Completing a habit grants **3 feeds**; every reflective act — a Journal entry, a habit journal note, or a saved Weekly Review — grants **1**; each todo completed today grants **1**, capped at **3 a day** (reopening withdraws it) (`features/pet/model/food.ts`, `earnedFoodFrom`).
- **Survival.** Decay is gentle: **one feed per day keeps any pet alive** (even the hungriest temperament). Neglect empties satiety, then drains health over ~4 days to permanent death.
- **Shared daily pool.** `availableFood = earnedToday − feedsUsedToday`, spent across all pets via the feed stepper.
- **Caps.** At most **3 alive pets** at once, and only **one adoption per calendar month** — but **releasing a pet immediately frees that month's slot**, so a delete-then-adopt works instantly.

`features/pet/ui/MoodSprite.tsx` wraps `features/pet/ui/PixelSprite.tsx` with mood-driven idle loops; all 8 moods (`dead`, `sick`, `hungry`, `sleeping`, `content`, `happy`, `excited`, `inLove`) are reachable from satiety/health/recency/time-of-day. Adding/applying the schema requires a running local Postgres (`npm run db:setup`, or `npm run prisma:migrate:deploy` against a configured database).

**Inline `style={{}}` is reserved for dynamic CSS-variable passthrough** (e.g. `style={{ "--mood-color": item.color }}`) so a generic module class can theme against per-data values. Every such usage is documented inline.

See `.agents/skills/atomic-habit-css-conventions/SKILL.md` and `.agents/skills/atomic-habit-design-system/SKILL.md` for the full styling and design-system conventions.

## Implementation Notes

- Screens read the authenticated backend snapshot from the root layout and issue mutations through server actions.
- Shared client state is exposed through `components/StoreProvider.tsx` and `lib/store/` as optimistic cache coordination. `lib/store/index.ts` composes `useStore` from per-feature slices (`features/<name>/store.ts`), and `lib/store/optimistic.ts` applies optimistic updates with rollback + toast on failure.
- Date keys use local `YYYY-MM-DD` strings via `lib/helpers.ts`.
- Schedule evaluation uses `features/habits/model/schedule.ts` helpers (`isScheduledForDate`, `nextScheduledDateKey`) to determine which habits appear on a given day.
- Streaks, completion rates, and analytics charts are **schedule-aware**: unscheduled days do not break streaks, and completion rates are measured against scheduled days (bonus completions can exceed 100%). See `features/habits/model/metrics.ts`.
- Design tokens live in `app/styles/tokens.css`; component classes live in `app/styles/components.css`; everything is re-imported by `app/globals.css`.
- Component-level and page-level styles are co-located CSS Modules; the design system follows SOLID + GRASP principles documented in `.agents/skills/atomic-habit-workflow/SKILL.md`.
- Auth pages (`/login`, `/register`) redirect already-authenticated users to the main app flow.
- **Data backup & restore.** Settings → Data offers a full account export and import. Export downloads an authoritative, versioned JSON envelope built server-side from the database at `GET /api/v1/export` (`features/settings/model/backup-export.ts`). Import merges a previously exported file: it validates against `features/settings/model/backup-envelope.ts`, then upserts every record by id / natural key inside one transaction via `mergeBackup` (`features/settings/server/backup-import.ts`) — additive only, never deleting existing data, and idempotent on re-import. Pets are exported for portability but intentionally **not** imported (the ecosystem is procedural, mortal, and adoption-capped). Todos (with their habit and identity links) are exported in full and imported by id; links to habits the account doesn't own are dropped, and open todos past the 50-open / 10-recurring caps are skipped and counted (done todos are never capped). Older backups without a `todos` block still import. The flow runs through `importDataAction` (`features/settings/actions.ts`).
- **Active-habit cap.** A user may have at most **3 active habits** at once. "Active" means not archived (`archivedAt == null`) and not inducted into the Hall of Fame (no `FormationVerdict` with `decision = formed`). The rule is enforced server-side as the source of truth: `createHabit` (`features/habits/server/habits.repository.ts`) counts active habits via `countActiveHabits` and returns a discriminated `{ ok: false, reason: "cap" }` result (mirrored by `createHabitAction` and a 409 from `POST /api/v1/habits`). The client mirrors it through the shared predicate in `features/habits/model/habit-cap.ts` (`MAX_ACTIVE_HABITS`, `activeHabitCount`, `remainingHabitSlots`): the new-habit page disables submission and explains the cap, and the optimistic store rolls back with a Toast on refusal. Inducted habits stay trackable but free a slot; existing over-cap data is grandfathered (never force-archived).
- The active OpenSpec changes are `max-3-active-habits` and `fix-helptip-mobile-overflow`.
- Provider choices and deployment notes are in `docs/architecture/backend-auth-mobile.md`.
- Security controls (CSP nonce, security headers, rate limiting, same-origin CSRF guard, and timing-safe auth) are enforced in `proxy.ts` + `lib/security/*`; edge protection is Azure Front Door + WAF with the App Service origin locked to the Front Door. See `docs/architecture/security.md`.
