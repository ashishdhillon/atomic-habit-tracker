# Agent Instructions

Canonical always-on instructions for every AI agent in this repo. Details live in project skills under `.agents/skills/` — load them just in time via the routing index below.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

Stack: Next.js 16.2 (App Router), React 19, TypeScript, Tailwind CSS 4, Framer Motion, Prisma (PostgreSQL), Auth.js v5 (JWT + credentials).

## Commands

```bash
npm exec vitest run [path]   # tests (never `npm test -- --run`; flags don't pass through)
npm run typecheck
npm run lint:app             # not `npm run lint` (includes generated/reference files)
npm run build && npm run bundle:check   # 230 KB gz first-load budget per route
npm run agents:validate      # after editing skills, agents or instruction files
npm run backend:validate     # full gate: agents + prisma + typecheck + lint + tests + build + bundle
npm run db:setup             # local Postgres on port 55432, dev user dev@atomicly.local / Atomicly1!
```

`npm install` sets `core.hooksPath` to `scripts/git-hooks/`; the pre-push hook runs agents:validate, typecheck, lint:app and tests. GitHub Actions is disabled at the repo level on purpose — the local gate is the CI. Do not re-enable Actions.

## Non-obvious rules (enforced or easy to get wrong)

- **Feature slices (ADR-0001):** business code lives in `features/<name>/` (`habits`, `stacks`, `reflection`, `settings`, `pet`, `todos`, `notifications`). Import another feature only via `@/features/<name>`, `/actions`, `/server`, `/store`, `/contracts` or `/ui` (ESLint error otherwise). `model/` stays free of React, Prisma and I/O.
- **Never re-export `contracts.ts` from a feature `index.ts`** — it drags Zod into every client bundle.
- **Data flow:** Postgres via Prisma repositories → `getStoreSnapshot()` in `app/(root)/layout.tsx` → client store (`lib/store/`) is an optimistic in-memory cache around server actions, not persistence. `localStorage` holds UI mirrors only (`atomicly:theme`, `atomicly:accent`).
- **Animation:** import `m` (never `motion`) from `framer-motion`; honour reduced motion.
- **Logging:** no raw `console.*` in app code; use `lib/logger.ts` (server) / `lib/logger-client.ts` (client).
- **Styling:** semantic tokens + `@/components/ui` primitives; colocated `*.module.css`; no inline `style={{}}` except CSS-variable passthrough or motion values. Light/dark themes only.
- **Security:** `proxy.ts` (not `middleware.ts`) owns CSP nonce, headers, rate limit and CSRF.
- Add `"use client"` only when needed. Keep files under ~300 lines / ~7 KB. `@/` maps to repo root.
- Business limits: max 3 active habits; max 50 open todos, of which 10 recurring (both server-enforced); pet caps and food economy live in the pet skill.

## Workflow

- Branch per task (`feat/`, `fix/`, `refactor/`, `docs/`, `test/`, `chore/`); small Conventional Commits; test every change; preserve unrelated user work.
- For OpenSpec work read `openspec/changes/<name>/` artifacts first; tick tasks only after code + validation.
- Update `README.md` / this file / the owning skill when routes, data flow or conventions change.

## Verify before handing off

1. Focused tests for what you touched, then `npm exec vitest run`.
2. `npm run typecheck && npm run lint:app`.
3. Broad app changes: `npm run build && npm run bundle:check`.
4. Instruction/skill/agent edits: `npm run agents:validate`.

## Risk levels

| Level | Examples | Rule |
|---|---|---|
| Low | docs, tests, skills, UI copy, CSS | proceed |
| Medium | feature code, server actions, store, dependencies | proceed; full gate before push |
| High | `.github/workflows/**`, `infra/**`, `k8s/**`, Prisma migrations, auth/`proxy.ts`/security, `.env*`/secrets, deployments | **requires explicit human approval** |

## Retries and hand-off

- Retry a failing step at most **2 times** with a changed approach, then stop and report.
- Hand-off/final report contract: *what changed* (files), *how it was verified* (commands + results), *what is left / risks*, *where reports went* (`.agent-reports/` for long agent output).

## Routing index

| Task | Load |
|---|---|
| Orientation, "where is X?" | `atomic-habit-project-walkthrough`, `atomic-habit-architecture` |
| Session workflow, commits | `atomic-habit-workflow`, `atomic-habit-pre-push-checklist` |
| Multi-file design / refactor | `atomic-habit-design-principles` |
| UI, tokens, nav, a11y | `atomic-habit-design-system`, `atomic-habit-css-conventions` |
| Motion | `atomic-habit-ui-animation` |
| Metrics, streaks, schedules | `atomic-habit-schedule-metrics` |
| Habit stacks | `atomic-habit-habit-stacking` |
| Pet ecosystem | `atomic-habit-pet-ecosystem` |
| Tests | `atomic-habit-test-engineer` (+ quality, tier, edge-case, mocking sub-skills) |
| Logging | `atomic-habit-logging` (no dedicated agent) |
| Security, auth, WAF | `atomic-habit-security` + `docs/architecture/security.md` |
| Local dev, DB, seed | `atomic-habit-local-dev` |
| Deploy, infra, CI, cost | `atomic-habit-forward-deploy-engineer`, `atomic-habit-pr-preview-env` |
| Spec-driven work | `openspec-propose`, `openspec-apply-change`, `openspec-archive-change`, `openspec-explore` |
| Improving skills | `skill-improvement-loop`, `atomic-habit-skill-editor` (explicit/end of session only) |

Custom agents live in `.github/agents/*.agent.md`. Architecture notes and ADRs: `docs/architecture/`. Design-system source of truth: `design-system/atomicly/MASTER.md`.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
