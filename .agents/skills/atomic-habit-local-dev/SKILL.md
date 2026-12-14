---
name: atomic-habit-local-dev
description: Local development setup, database lifecycle, seed/demo data, and validation commands for Atomicly. Use whenever spinning up a fresh checkout, running local Postgres, seeding fake history, executing tests/typecheck/build, or running the local Kubernetes overlay. Source of truth for the `scripts/local-db.ps1` and `scripts/local-kube.ps1` helpers and the validation pipeline.
---

# Atomicly Local Dev

> **TL;DR:** `npm install` → `npm run db:setup` → `npm run dev`. Local Postgres binds to **55432**. Validate with `npm exec vitest run && npm run typecheck && npm run lint:app && npm run build`.

## 1. First-run setup

```bash
npm install
npm run db:setup   # starts Docker postgres, runs migrations, seeds dev account
npm run dev
```

Dev credentials: `dev@atomicly.local` / `Atomicly1!`

The local Postgres container binds to **port 55432** (not 5432) to avoid conflicts.

## 2. Local DB helper (`scripts/local-db.ps1`)

One entry point for the local DB, accounts and E2E. No arguments opens a numbered menu (prints help when stdin is redirected). Guard: refuses `NODE_ENV=production` and any `DATABASE_URL` that is not `localhost|127.0.0.1:<port>/atomicly` (port not pinned). Full command table: `scripts/README.md`.

```powershell
.\scripts\local-db.ps1 setup                                   # idempotent: compose up --wait, migrate deploy, seed dev user
.\scripts\local-db.ps1 accounts [list] [filter|--all]          # emails + sign-in password ("(custom)" if changed)
.\scripts\local-db.ps1 accounts create <email> <password> [name]
.\scripts\local-db.ps1 accounts reset-password <email|--all> [password]   # default Atomicly1!
.\scripts\local-db.ps1 random-data 5 8 45 -CleanFirst -Force   # users habits days
.\scripts\local-db.ps1 fake-history 3 8 120
.\scripts\local-db.ps1 e2e e2e/todos.spec.ts --project=chromium   # setup + reset dev user + playwright, RATE_LIMIT_DISABLED=true
.\scripts\local-db.ps1 serve                                   # setup + accounts + next dev :3000, rate limit off
.\scripts\local-db.ps1 clean -Force                            # TRUNCATE every public table except _prisma_migrations
```

- Seeders are real TS files: `scripts/local/seed-random-data.ts` (`demo<n>@atomicly.local`) and `scripts/local/seed-fake-history.ts` (`history<n>@atomicly.local`); counts arrive via `ATOMICLY_RANDOM_*` / `ATOMICLY_HISTORY_*` env vars. Both delete and re-create their users, so re-running is safe.
- `random-data` gives each demo user five sample todos (favourite, overdue, weekly recurring, done + habit-linked, next week). Both seeders link a disjoint subset of habits into 1–2 stack chains.
- `scripts/local/accounts.ts` cannot import `lib/repositories/*` (they are `server-only`); it talks to `db` directly. Passwords are bcrypt hashes, so `list` only *verifies* against `Atomicly1!` (deduped per hash) — plaintext is never recoverable. `*@atomicly.test` throwaway E2E sign-ups are hidden unless `--all`.
- `e2e` / `e2e-prepare` delete and re-seed `dev@atomicly.local` (cascade) — data on that account is lost.
- npm shortcuts pass positional args (`npm run db:random -- 5 8 45`, `npm run db:e2e -- --project=chromium`, `db:accounts`, `db:serve`); call the `.ps1` directly for switches like `-CleanFirst -Force`.
- All seeded accounts use `Atomicly1!`.
## 3. Validation commands

```bash
npm run test:run               # unit/integration tests (Vitest)
npm exec vitest run            # equivalent — preferred for focused runs
npm run test:e2e               # end-to-end tests (Playwright)
npm run typecheck              # TypeScript
npm run lint:app               # scoped lint for app/components/features/lib/scripts
npm run build                  # production build
npm run bundle:check           # first-load JS budget (230 KB gz) — run after build
npm run prisma:migrate:status  # local migration status check
npm run backend:validate       # Prisma, TypeScript, lint, tests, build, and bundle:check
```

> `npm test -- --run` does not pass flags through reliably. Always use `npm exec vitest run`.

## 3a. End-to-end tests (Playwright)

Playwright is already configured (`playwright.config.ts`, specs in `e2e/`). The
config spins up its own web server (`npm run dev` locally) and reuses an
existing one, so you only need a **migrated, seeded database**.

```powershell
# One step: DB up + migrate + clean dev user + Playwright (rate limiting off)
.\scripts\local-db.ps1 e2e e2e/main-flow.spec.ts --project=chromium

# Or manually: 1. ensure the DB is migrated and the dev account exists
npm run db:setup                                  # or `npm run db:seed` if Postgres is already up

# 2. Run E2E. Two projects run by default: chromium + Mobile Chrome.
npm run test:e2e                                  # whole suite, both projects
npx playwright test e2e/main-flow.spec.ts         # one file, both projects
npx playwright test e2e/main-flow.spec.ts --project=chromium   # focused, fast
npx playwright test e2e/main-flow.spec.ts --grep "Switching themes"
npx playwright test --list                        # parse/list without running
```

- **Auth is automatic.** `e2e/auth.setup.ts` is a `setup` project that logs in as
  `dev@atomicly.local`, dismisses onboarding, and saves `e2e/.auth/user.json`;
  the browser projects depend on it via `storageState`. Tests start signed in.
- **Specs:** `e2e/main-flow.spec.ts` (core journeys), `e2e/stack.spec.ts`
  (habit stacking), `e2e/pet-adoption.spec.ts` (+ `e2e/pet-helpers.ts`),
  `e2e/password-change.spec.ts` and `e2e/help-tip-overflow.spec.ts`. See the Tier-3 conventions in `atomic-habit-test-tier-policy`.
- A failed `scripts/__tests__/local-db.test.ts` under the full Vitest run is a
  known flake (it spawns `tsx`); it passes when run in isolation.
- **Rate limiting.** `proxy.ts` rate-limits auth and API routes in memory. A long
  local E2E run that signs in repeatedly can hit HTTP 429; start the server with
  `RATE_LIMIT_DISABLED=true` (the same switch PR previews use) to turn the
  limiter off. Never set it in production.

### Troubleshooting a "broken" E2E run

Most E2E breakage on Windows is **environmental, not a test defect**. The usual
symptoms and fix:

- `Error: Timed out waiting 120000ms from config.webServer.` — a **stale process
  is holding port 3000** (a previous `next dev` or Playwright `test-server` that
  never exited), so Playwright's freshly spawned server can't bind.
- `Target page, context or browser has been closed` / `browser has been closed`
  cascading across most tests — the web server **died mid-run**. This happens if
  you pre-start `npm run dev` in a separate background/async shell that gets torn
  down; **don't** do that. Let Playwright own its server.

Recovery — kill stray Node servers, confirm port 3000 is free, then re-run clean:

```powershell
# Find and stop leftover next/playwright node processes
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.CommandLine -match 'next|playwright' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue   # should be empty
npm run db:seed
npx playwright test e2e/main-flow.spec.ts --project=chromium   # let Playwright manage the server
```

A clean chromium run is ~45s; both projects ~1.2m. If those pass, the breakage
was operational — no code change needed.

## 4. Local Kubernetes (Docker Desktop)

Helper at `scripts/local-kube.ps1`:

```bash
npm run kube:deploy          # build images and apply k8s/local manifests
npm run kube:update          # rebuild app image and roll the deployment
npm run kube:restart         # restart the deployment pods
npm run kube:stop            # scale the deployment to zero
npm run kube:cleanup         # delete the local namespace and images
```

Local k8s manifests can be validated without applying them by running `kubectl kustomize k8s/local`; deterministic manifest assertions live in `scripts/__tests__/local-k8s.test.ts`.

## 5. Source of truth

This skill summarises commands maintained in `package.json` and `scripts/README.md`. If they disagree, `package.json` wins — please update this skill.

## See Also

- `atomic-habit-architecture` — where things live in the tree
- `atomic-habit-pre-push-checklist` — what to run before pushing
- `atomic-habit-forward-deploy-engineer` — production deployment context
