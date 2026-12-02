# AGENTS.md — Hoardr Coding Agent Guide

This file orients any coding agent working in `hoardr-free`. It is an operational summary only — when anything conflicts, the canonical sources win.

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

## Verification Discipline

- Ship deterministic, offline proof; do not fabricate test results.
- Use the verification commands required by the assigned plan. Common gates include `pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit`, and `pnpm test:contract`.
- Paste actual command output in PRs and task updates.
