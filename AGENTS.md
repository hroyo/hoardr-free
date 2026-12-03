# AGENTS.md — Hoardr Coding Agent Guide

## What this repo is

**Hoardr** is a three-sided exchange for free stuff, monetized like an ad network. A personal agent watches free-stuff feeds (Craigslist free, Freecycle, curb alerts, first-party posts), filters out junk through an auditable judge, and alerts recipients only to verified gems — *"94 scanned · 3 worth your time."* Recipients get curated free goods; givers get items gone fast; buyers (brands, promoters, agents) pay for targeted giveaway distribution and metered API access. Read [`PRODUCT.md`](./PRODUCT.md) §1 for the full definition before your first task.

This repository (`hroyo/hoardr-free`) **IS the product** — the monorepo containing the API, mobile app, web app, workers, and all product documentation. It is built by cofounders **Hadrien and Rod**, working both directly and through coding agents.

## What this repo is NOT: the factory

The company-operations machinery that helps build Hoardr — Devin worker orchestration, GTM/marketing loops, cloud `eve` agents, Vercel Board topology — lives in a **separate repository, `hroyo/hoardr-factory`**, documented in [`docs/FACTORY.md`](./docs/FACTORY.md). The separation is a deliberate security boundary (governance air-gap): agents with write access here must never be able to modify their own guardrails. This repo builds, tests, and deploys 100% independently of the factory. If you are an agent working here, you are building *the product* — factory instructions, approval policies, and ops connectors are out of scope and mostly out of reach by design.

This file is an operational summary only — when anything conflicts, the canonical sources win.

## Source of Truth

Read these before changing code:

1. [`ARCHITECTURE.md`](./ARCHITECTURE.md) — system topology, module boundaries, data ownership, security/compliance guardrails, and ADRs.
2. [`BUILD_PLAN.md`](./BUILD_PLAN.md) — pinned v0 stack, cost/verification contract, and execution workstreams.
3. [`plans/README.md`](./plans/README.md) — wave ordering, ownership matrix, and anti-conflict rules.
4. The specific `plans/*.md` file for the assigned task — implementation scope, deliverables, and verification gate.
5. [`UI_GUIDELINES.md`](./UI_GUIDELINES.md) — **required for any task touching `apps/web`, `apps/mobile`, or `assets/`**: brand tokens, approved contrast pairings, typography, mascot rules, and the PR review checklist.

## Documentation Layout

Three tiers: root = canonical contract (normative, enforced — win on conflict); `docs/` = narrative & strategy (directional); `plans/` = execution tracks. See [`README.md`](./README.md) for the full map. Never place new docs outside this system.

## Plan Ownership Rules

- Stay strictly inside the assigned plan's **Exclusive Write Ownership** globs.
- Never edit files outside those globs, especially root `package.json`, `pnpm-lock.yaml`, `packages/db/src/schema/index.ts`, or `apps/api/src/routes/index.ts`.
- During Wave 1, never edit frozen `packages/contracts/**` or generate SQL migrations in a feature PR. If a contract change is required, stop and escalate for a standalone contract PR.
- Treat `packages/contracts/**` as read-only dependencies unless the task explicitly belongs to Wave 0 foundation work.

## Git Rules

- Never push to `main`.
- Work only on `factory/*` branches.
- Never merge PRs unless explicitly authorized by a human maintainer.
- Open draft PRs for implementation work and include real verification command output.

## Mobile / Expo Rule

All Expo and mobile builds run exclusively on **EAS Cloud**. Never run local Xcode builds, `simctl`, `adb`, local simulator verification, or local Expo dev builds. Mobile verification must use EAS Build/EAS Simulator artifacts.

## Lane Architecture (Non-Negotiable)

Dev and prod are **parallel deployment lanes of the same system** — complete duplicate infrastructure, not different architectures (ADR-2). Rules for every agent:

- **Never run ambiguous commands.** `pnpm start`, `pnpm build`, `pnpm deploy`, bare `export` etc. deliberately refuse. Always use the explicit `:dev` or `:prod` variant (e.g. `pnpm start:dev`, `pnpm deploy:prod`).
- **Default to the dev lane.** Dev work targets dev-lane infrastructure (`hoardr-dev` Vercel project, dev Neon project, dev workflow runtime, dev R2). Prod commands are for promotion only and should effectively never appear in a routine feature PR.
- **Lane ≠ execution mode.** A local dev server pointed at prod infrastructure is a valid-but-dangerous mode; `--prod` deploys into the *dev* Vercel project are normal. Lane is chosen by which env/credentials are loaded, not by deploy flags.
- **The environment is never ambient.** Lane scripts explicitly load the lane env file and disable implicit dotenv loading. Never rely on shell env state, `.env.local`, or "whatever the CLI was last linked to" — deploy CLIs must always be passed explicit project targets. Raw `vercel deploy`, `eas build`, `drizzle-kit push`, package-level `dev`/`build`/`start`, and other platform commands bypass the lane guards and are forbidden for lane-dependent work unless a root lane wrapper invoked them.
- **Never hardcode lane-specific values.** Endpoints, project IDs, database URLs, and bucket names arrive exclusively via the lane env. Code must be lane-agnostic: the same build promotes unchanged to prod.
- **Data never migrates between lanes.** Dev data stays in dev. There is no dev→prod data path.
- **Every runtime role exists twice.** Separate Vercel projects, Neon projects, workflow runtime instances, and R2 namespaces per lane — workflows/queues/crons share zero state across lanes. Never assume a singleton instance.
- **Exactly one active env file per lane.** `env/dev.env` and `env/prod.env` are the real gitignored lane files. `env/dev.example.env` and `env/prod.example.env` are committed templates only. Lane commands load exactly one real file; no `.local.env` or `.ci.env` merging. Because there is no mode-specific override file, localhost API values are valid for `start`/`build` development mode but make `deploy` refuse; a deployable lane file must point at that lane's hosted HTTPS API.
- **Mobile lane config is public config; server lane secrets are server-only.** The app may know `EXPO_PUBLIC_API_BASE_URL` and related public values, but `DATABASE_URL` and every other database/server credential must never appear in `apps/mobile`, EAS app variables, `EXPO_PUBLIC_*`, or client bundles.
- **Preview is not a lane.** Native `preview` builds are production-shaped binaries against **dev** infrastructure; they never touch prod data. `development` = dev lane + inner-loop dev client, `preview` = dev lane + release-shaped artifact, `production` = prod lane + release artifact. Lane ≠ mode still applies locally: an explicit `start:prod` may run the development native shell against prod infrastructure, but EAS `development`/`preview` build profiles remain dev-lane-only.
- **Lane labels are cross-checks, not authority.** Use actual configured endpoint/credential values for behavior. Labels such as `HOARDR_LANE` are for display, telemetry, and build-time consistency checks; mismatches must fail closed.

## Non-Negotiable Engineering Principles

These apply to every task in every wave, independent of lane rules:

- **One canonical authority per piece of state.** Every entity has exactly one writer (ARCHITECTURE.md §7). `apps/api` is the single write authority and composition root; never write to shared state from scrapers, workers, or UI bypassing it. If two components both need to mutate something, stop — the ownership model is wrong or you are in the wrong place.
- **Fail closed at trust boundaries.** Webhooks, ingest endpoints, MCP tools, and authz checks must reject on any doubt: missing signature, unknown sender, unparseable payload, missing env config. Never default-to-allow, never swallow-and-continue across a trust boundary. A configuration error must be a loud crash at startup, not a silent open door at runtime.
- **Deploy scripts always build first.** No deploy path may ship stale artifacts. `deploy:dev`/`deploy:prod` must build as part of the deploy flow — never deploy-then-build, never assume a prior build ran. The Vercel lane pipeline is: local lane build → artifact lane audit → explicit-project `vercel pull`/`vercel build` → prebuilt artifact audit → `vercel deploy --prebuilt` → web/API `/health` lane proof.
- **Platform variants instead of `Platform.OS` branching.** In `apps/mobile`, platform-specific behavior lives in `.ios.tsx` / `.android.tsx` / `.web.tsx` / `.native.tsx` file variants. `Platform.OS ===` conditionals in shared components are a lint failure, not a style choice.
- **Expo dependencies installed through `npx @expo/agent-cli install`.** Never raw `pnpm add`/`npm install` inside `apps/mobile` — SDK-compatible version resolution is mandatory (see `apps/mobile/AGENTS.md`).
- **Environment config is validated, not assumed.** Lane scripts and service entrypoints validate required env vars at startup and refuse with a clear message when they are missing or still placeholder values (`replace-with-*`). Never silently fall back to a default for infrastructure endpoints or secrets.

## Scars (Hard-Won Lessons — append, never rewrite)

- *Rules without enforcement machinery are worse than no rules.* The lane scripts (`scripts/lane/*`) were declared in `package.json` before they existed — every command failed with confusing module-not-found errors instead of refusing cleanly. When you add a rule, add the mechanism that enforces it in the same change.
- *Verification gates that error teach agents to skip gates.* `check:types`/`check:boundaries`/`test:unit` were declared while `turbo.json`, `.dependency-cruiser.cjs`, and `vitest.config.ts` were missing. A gate must either pass/fail meaningfully or not exist yet — never exist broken.
- *`Platform.OS` branching crept in through scaffold template code.* Demo/boilerplate code is real code the moment it lands — apply the rules to scaffolding or delete the scaffolding.
- *Turborepo does not automatically forward lane env into child tasks.* If a lane key is missing from `globalPassThroughEnv`, package scripts see a different environment than the lane wrapper validated. Keep the lane env key list in `turbo.json` complete when adding infrastructure config.
- *Next 16 Cache Components reject legacy `dynamic = "force-dynamic"` route config.* Request-time health/lane proof must come from actual request-time input (for example the `Request` object or `connection()`), not removed pre-Cache-Components segment config.
- *`.vercel` env files are generated CLI inputs, not lane config.* The deploy pipeline refreshes them through explicit-project `vercel pull` immediately before `vercel build`. Never hand-edit them, never copy them into `env/`, and never treat them as input to any command outside that same deploy pipeline.

## Verification Discipline

- Ship deterministic, offline proof; do not fabricate test results.
- Use the verification commands required by the assigned plan. Common gates include `pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit`, and `pnpm test:contract`.
- Paste actual command output in PRs and task updates.

## Progress Pings

If given a Board thread/task (e.g. `BOARD_TASK`): `vercel board post <id>` **immediately when blocked** with the specific question, and **when done** with summary + real verification output + PR link. Milestones only. No thread given — skip this rule.
