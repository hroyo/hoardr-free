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
- **The environment is never ambient.** Lane scripts explicitly load the lane env file and disable implicit dotenv loading. Never rely on shell env state, `.env.local`, or "whatever the CLI was last linked to" — deploy CLIs must always be passed explicit project targets.
- **Never hardcode lane-specific values.** Endpoints, project IDs, database URLs, and bucket names arrive exclusively via the lane env. Code must be lane-agnostic: the same build promotes unchanged to prod.
- **Data never migrates between lanes.** Dev data stays in dev. There is no dev→prod data path.
- **Every runtime role exists twice.** Separate Vercel projects, Neon projects, workflow runtime instances, and R2 namespaces per lane — workflows/queues/crons share zero state across lanes. Never assume a singleton instance.

## Verification Discipline

- Ship deterministic, offline proof; do not fabricate test results.
- Use the verification commands required by the assigned plan. Common gates include `pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit`, and `pnpm test:contract`.
- Paste actual command output in PRs and task updates.

## Progress Pings

If given a Board thread/task (e.g. `BOARD_TASK`): `vercel board post <id>` **immediately when blocked** with the specific question, and **when done** with summary + real verification output + PR link. Milestones only. No thread given — skip this rule.
