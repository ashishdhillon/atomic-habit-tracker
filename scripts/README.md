# Scripts

This folder contains local automation helpers for Atomicly development.

## Local Database Helper (`local-db.ps1`)

One entry point for the local Docker Postgres database, test accounts and end-to-end (E2E) testing. Run it with no arguments for a numbered menu:

```powershell
.\scripts\local-db.ps1            # or: npm run db:local
```

Every command refuses to run when `NODE_ENV=production` or when `DATABASE_URL` is not a local (`localhost` / `127.0.0.1`) database named `atomicly`. The port is not pinned (default `55432`).

| Command | What it does |
| --- | --- |
| `setup` | Start Postgres, apply migrations, ensure `dev@atomicly.local` exists. Safe to re-run. |
| `accounts [list] [filter\|--all]` | List local accounts with the password to sign in with (see below). |
| `accounts create <email> <password> [name]` | Create an account (same password rules as the register page). |
| `accounts reset-password <email\|--all> [password]` | Set a known password (default `Atomicly1!`). |
| `random-data [users habits days]` | Demo users `demo<n>@atomicly.local` with habits, stacks, check-ins, journals, reviews, todos. |
| `fake-history [users habits days]` | History users `history<n>@atomicly.local` with long past history. |
| `e2e-prepare` | `setup`, then wipe the dev user's data so Playwright starts from a clean slate. |
| `e2e [playwright args]` | `e2e-prepare`, then `playwright test` with rate limiting off. |
| `serve` | `setup`, list accounts, then start `next dev` on port 3000 with rate limiting off for manual testing. |
| `clean` | Delete every row in every table (keeps migrations). Asks to type `CLEAN` unless `-Force`. |
| `reset` | Drop the Docker volume and run `setup` again. |
| `up` / `down` / `logs` | Docker Postgres lifecycle. |
| `migrate-dev -MigrationName <name>` / `migrate-deploy` / `seed` | Prisma migrations and the dev-user seed. |
| `help` | Print this list. |

The seeders live in `scripts/local/` as normal, type-checked TypeScript files. Pass `-CleanFirst -Force` to `random-data` / `fake-history` to start from an empty database.

### Accounts and passwords

Passwords are stored only as bcrypt hashes, so they can never be read back. `accounts list` checks each hash against the seed password `Atomicly1!` and prints it when it matches. Otherwise it shows `(custom)`, and you can run `accounts reset-password <email>` to set a known password. Throwaway `*@atomicly.test` sign-ups created by the E2E specs are hidden unless you pass `--all`.

| Account | Password | Created by |
| --- | --- | --- |
| `dev@atomicly.local` | `Atomicly1!` | `setup` / `seed` (Playwright signs in as this user) |
| `demo1@atomicly.local`, ... | `Atomicly1!` | `random-data` |
| `history1@atomicly.local`, ... | `Atomicly1!` | `fake-history` |

### Local E2E testing

```powershell
# Playwright (starts its own dev server on :3000 or reuses a running one)
.\scripts\local-db.ps1 e2e                                         # whole suite
.\scripts\local-db.ps1 e2e e2e/todos.spec.ts --project=chromium    # one spec, desktop only
.\scripts\local-db.ps1 e2e --headed --grep "board"

# Manual testing in your own browser
.\scripts\local-db.ps1 serve
```

`e2e` deletes and re-creates `dev@atomicly.local`, so any data on that account is lost. Use a demo account for data you want to keep. If Playwright times out waiting for its web server, a stale process is holding port 3000; the script warns when the port is already in use.

### npm shortcuts

npm passes positional arguments through, so these work without calling PowerShell directly:

```powershell
npm run db:local                         # menu
npm run db:accounts -- list demo
npm run db:random -- 5 8 45              # users habits days
npm run db:fake-history -- 3 8 120
npm run db:e2e -- e2e/todos.spec.ts --project=chromium
npm run db:serve
npm run db:clean
```

Call the `.ps1` directly when passing switch flags such as `-CleanFirst` or `-Force`.

## Local Kubernetes Helper

Use `local-kube.ps1` to build the local Docker images, apply the Docker Desktop Kubernetes overlay, rerun migrations, restart the app deployment, stop app pods, or delete the local Kubernetes resources.

## Prerequisites

- Docker Desktop or a compatible Docker engine.
- Node.js dependencies installed with `npm install`.
- A local `.env` file copied from `.env.example`.

```powershell
Copy-Item .env.example .env
npm install
```

## Local Kubernetes npm shortcuts

```powershell
npm run deploy:kube
npm run kube:deploy
npm run kube:update
npm run kube:restart
npm run kube:stop
npm run kube:cleanup
```

## Troubleshooting

If Docker is not running, commands that start or access Postgres fail with a Docker engine or named pipe error. Start Docker Desktop and rerun the command.

If the script says `DATABASE_URL is not set`, copy `.env.example` to `.env`.

If the script refuses a non-local database URL, check `.env` and make sure it points at a local `atomicly` database, for example:

```text
DATABASE_URL="postgresql://postgres:postgres@localhost:55432/atomicly?schema=public"
```
