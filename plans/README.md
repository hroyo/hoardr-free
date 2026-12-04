# Hoardr Agent Execution Plans

Independent, zero-overlap sub-plans derived from `PRODUCT.md`, `ARCHITECTURE.md`, and `BUILD_PLAN.md`.
Each file is self-contained and designed to be handed directly to a separate human or coding agent without merge conflicts.

---

## Execution Order (3 Waves)

```mermaid
flowchart TB
    W0["Wave 0 (Sequential Gate)<br/>00-foundation-spine.md"]

    subgraph W1["Wave 1 — Parallel Fan-Out (Zero Shared Write Paths)"]
        P1["01-identity-ledger-realtime"]
        P2["02-supply-actors"]
        P3["03-judge-evals"]
        P4["04-demand-matching"]
        P5["05-transactions-billing"]
        P6["06-mobile-expo"]
        P7["07-web-gtm"]
    end

    W2["Wave 2 — CLOSED/absorbed<br/>08-integration-e2e.md"]

    W3["Wave 3 — Agent Harness (active)<br/>10-agent-harness-wave.md"]

    W0 --> P1 & P2 & P3 & P4 & P5 & P6 & P7 --> W2 --> W3
```

1. **Wave 0 (`00-foundation-spine.md`)** runs first with **1 agent** and merges to `main`. It freezes all shared interfaces (`packages/contracts/*`), installs pinned dependencies, and creates stubbed barrel exports so parallel agents never touch shared root or index files.
2. **Wave 1 (`01`–`07`)** runs up to **7 agents in parallel** on separate branches. Every track owns strictly disjoint paths.
3. **Wave 2 (`08-integration-e2e.md`)** runs after Wave 1 merges, generating the unified SQL migration, wiring the full Vercel Workflows master sagas, and proving the end-to-end system (including the 8-task canonical agent suite in Vercel Sandbox).

---

## Current Implementation Baseline (2026-12-05 — post "Real Loop" wave)

The Wave 1 plan files are now **mostly-complete directional briefs, not greenfield scaffolds**. `main` contains working thin-to-real slices for nearly every track. Do not re-scaffold or replace them without an explicit human decision; extend them inside the ownership rules below.

Already landed on `main`:

- Identity/auth/ledger foundation: Better Auth email sessions, OAuth/client machinery, principals, idempotent command receipts, transactional outbox rows, queue-consumer shape, durable in-app notification rows, hosted API proof.
- Supply: first-party listings with real photo pipeline (sharp re-encode, WebP thumb/card/full variants in private R2, thumbhash/pHash metadata, signed read URLs); Craigslist SF free ingestion with raw R2 capture, exact + Tier-2 near-duplicate cluster dedupe, external photo fetching through the same pipeline, per-source freshness TTLs, cron-driven ingest poll/stale sweep/revalidation sweep, takedown endpoint, read-time PII redaction, ingest circuit breaker.
- Judge: real spend-ladder pipeline — Tier-0 deterministic vetoes, Tier-1 typed battery through Vercel AI Gateway (`generateObject`, zero tools, untrusted-data delimiters), deterministic decision layer as sole authority, cost breaker, graceful degradation to deterministic-only without gateway auth, 35-fixture offline eval harness (`pnpm eval:regression`) with differential prompt-injection proof.
- Demand: wants with geo (lat/lng/radius) + kind + min-value; strict SQL match read model (ACTIVE/fresh/keeper/takedown/price/geo/cluster-dedupe/first-party-priority/strictness threshold); pgvector HNSW embeddings with deterministic keyword fallback; structured worth components + one-sentence explanations; match lifecycle sweep.
- Transactions: claim creation/cancellation, lease-expiry cron sweep with inventory restoration and notifications, participant-only exchange threads, typed turns, pickup details hidden until acceptance (read-path enforced, giver-only), report/no-show flow to DISPUTED, two-sided handoff confirmation to FULFILLED.
- Mobile/product client: Expo web sign-in/sign-up, feed with photos, posting with photo upload, detail, wants with geo inputs, matches inbox with worth explanations, pickups, full exchange room (pickup disclosure/report/lease countdown), notification center — deployed at the dev EAS Hosting alias.
- Web/GTM: marketing landing page and waitlist-to-app handoff on the Next.js marketing surface; the product app remains the Expo web client.
- Automation: six Vercel cron entries (outbox sweep, ingest poll, stale sweep, revalidation sweep, expired-claims sweep, stale-match sweep) hitting internal-worker endpoints via platform-injected CRON_SECRET auth.
- Verification baseline: typecheck, boundary checks, unit tests, live ephemeral-Neon contract tests (including strict matcher + supply automation + exchange completion), offline eval regression, dev build, web lint.

Remaining gaps before Wave 2 (integration gate) honestly opens:

| Area | Gap |
|---|---|
| AI Gateway auth | No per-lane `AI_GATEWAY_API_KEY` provisioned yet; deployed lanes rely on Vercel OIDC. If OIDC is insufficient, judging degrades to deterministic-only and embeddings to keyword — verify live behavior before claiming real LLM quality. |
| Eval/policy machinery | Policy promotion is manual; no promotion CLI, no drift backcheck cron, no Tier-2 escalation, capability corpus thin. |
| Push/email delivery | Notifications are durable in-app rows only; no Expo push tokens, no email channel. |
| Sessions/auth hardening | `x-hoardr-session-token` localStorage transport is the interim model (XSS-exposed); open founder decisions in DECISIONS.md (session transport, link host, callback schemes, API domain) remain open. |
| Supply depth | One scrape source only; no browser-runner sources; freshness/revalidation cron timing unproven at scale; no strictness auto-retune wiring. |
| GTM | Waitlist persistence/analytics unresolved. |
| Payments/buyers | Entirely out of scope so far. |

Do not start Wave 2 unified migrations/master sagas until these gaps are consciously accepted or closed and a human explicitly opens the integration gate.

---

## Ownership Matrix (Wave 1 — Strictly Disjoint)

| Plan | Exclusive Write Ownership | Read-Only Dependencies |
|---|---|---|
| [`01-identity-ledger-realtime.md`](./01-identity-ledger-realtime.md) | `packages/core/src/domains/{identity,ledger}/**`<br>`packages/core/src/ports/{auth,realtime,queue}/**`<br>`packages/db/src/schema/{identity,ledger}.ts`<br>`apps/api/src/routes/{identity,ledger}.ts`<br>`apps/api/src/realtime/**` | `packages/contracts/**` |
| [`02-supply-actors.md`](./02-supply-actors.md) | `packages/core/src/domains/supply/**`<br>`packages/core/src/ports/storage/**`<br>`packages/db/src/schema/supply.ts`<br>`apps/api/src/routes/supply.ts`<br>`apps/actors/**`<br>`apps/worker/src/tasks/supply/**` | `packages/contracts/**` |
| [`03-judge-evals.md`](./03-judge-evals.md) | `packages/core/src/domains/judge/**`<br>`packages/core/src/ports/llm/**`<br>`packages/db/src/schema/judge.ts`<br>`apps/api/src/routes/judge.ts`<br>`packages/evals/**`<br>`apps/worker/src/tasks/judge/**` | `packages/contracts/**` |
| [`04-demand-matching.md`](./04-demand-matching.md) | `packages/core/src/domains/demand/**`<br>`packages/core/src/read-models/match-search.ts`<br>`packages/db/src/schema/demand.ts`<br>`apps/api/src/routes/demand.ts`<br>`apps/worker/src/tasks/demand/**` | `packages/contracts/**`<br>`packages/db/src/schema/{supply,judge}.ts` |
| [`05-transactions-billing.md`](./05-transactions-billing.md) | `packages/core/src/domains/transactions/**`<br>`packages/core/src/ports/{metering,channels}/**`<br>`packages/db/src/schema/transactions.ts`<br>`apps/api/src/routes/transactions.ts`<br>`apps/worker/src/tasks/transactions/**` | `packages/contracts/**` |
| [`06-mobile-expo.md`](./06-mobile-expo.md) | `apps/mobile/**` | Typed client + OpenAPI mocks from `packages/contracts/**`<br>`packages/brand/**` |
| [`07-web-gtm.md`](./07-web-gtm.md) | `apps/web/**`<br>`packages/core/src/domains/gtm/**`<br>`packages/core/src/read-models/seo-heatmaps.ts`<br>`packages/db/src/schema/gtm.ts`<br>`apps/api/src/routes/gtm.ts`<br>`apps/worker/src/tasks/gtm/**` | `packages/contracts/**`<br>`packages/brand/**` |

---

## Four Rules Every Agent Must Follow

1. **Stay inside your owned paths.** Never edit files outside your plan's `Exclusive Write Ownership` list — including root `package.json`, `pnpm-lock.yaml`, `schema/index.ts`, or `routes/index.ts`.
2. **Contracts are frozen during Wave 1.** Never edit `packages/contracts/**` inside a feature PR. If a schema change is genuinely required, open a tiny standalone contract PR first and rebase after merge.
3. **Do not generate SQL migrations in Wave 1.** Test your Drizzle schema with `pnpm db:push:dev` (`drizzle-kit push`) against the dev-lane Neon database — never bare/ambiguous commands, lane selection is always explicit (ADR-2). Wave 2 runs `drizzle-kit generate` once after all Wave 1 PRs merge so `_journal.json` never collides.
4. **Ship with deterministic offline proof.** Every Wave 1 PR must pass `pnpm check:types`, `pnpm check:boundaries`, and its own unit + contract tests with zero live third-party API keys (use port test doubles from Wave 0).
