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

    W2["Wave 2 (Integration Gate)<br/>08-integration-e2e.md"]

    W0 --> P1 & P2 & P3 & P4 & P5 & P6 & P7 --> W2
```

1. **Wave 0 (`00-foundation-spine.md`)** runs first with **1 agent** and merges to `main`. It freezes all shared interfaces (`packages/contracts/*`), installs pinned dependencies, and creates stubbed barrel exports so parallel agents never touch shared root or index files.
2. **Wave 1 (`01`–`07`)** runs up to **7 agents in parallel** on separate branches. Every track owns strictly disjoint paths.
3. **Wave 2 (`08-integration-e2e.md`)** runs after Wave 1 merges, generating the unified SQL migration, wiring the full Vercel Workflows master sagas, and proving the end-to-end system (including the 8-task canonical agent suite in Vercel Sandbox).

---

## Current Implementation Baseline (2026-12-04)

The Wave 1 plan files are now **directional completion briefs, not greenfield scaffolds**. `main` already contains thin end-to-end product slices. Do not re-scaffold or replace them without an explicit human decision; extend them inside the ownership rules below.

Already landed on `main`:

- Identity/auth/ledger foundation: Better Auth email sessions, OAuth/client machinery, principals, idempotent command receipts, transactional outbox rows, queue-consumer shape, and hosted API proof.
- Supply: first-party listing creation/feed/detail, quantity-aware claims, Craigslist SF free ingestion through `apps/api`, exact `(source, external_key)` dedupe, retry-safe ingestion batches, private raw HTML capture in R2, and external listings clearly labeled/deep-linked rather than claimable in Hoardr.
- Demand: wants and deterministic keyword/category matches with explanations and a web-testable matches inbox. Strictness tiers are stored but not yet behaviorally meaningful.
- Transactions: first-party claim creation, participant-only exchange threads, typed pickup turns, serialized proposal/accept/handoff flow, and two-sided handoff confirmation reaching `FULFILLED`.
- Mobile/product client: Expo web sign-in/sign-up, feed, posting, detail, wants/matches, pickups inbox, and exchange room deployed at the dev EAS Hosting alias.
- Web/GTM: marketing landing page and waitlist-to-app handoff exist on the Next.js marketing surface; the product app remains the Expo web client.
- Verification baseline: typecheck, boundary checks, unit tests, live ephemeral-Neon contract tests, dev build, and web lint pass on the integrated tree.

The next overnight wave is **Wave 1 completion/hardening, not Wave 2**. Recommended track missions:

| Track | Overnight mission | Explicitly not yet |
|---|---|---|
| `01-identity-ledger-realtime` | Harden agent/MCP auth, API-key/delegation lifecycle, queue/outbox operational proof, and session/security edges. | No auth redesign; no relaxation of lane/session isolation. |
| `02-supply-actors` | Implement the photo ingest pipeline (EXIF stripping, WebP variants, thumbhash, pHash metadata), public variant storage, freshness/revalidation, scheduled ingestion, and first dedupe beyond exact external IDs. | No scraper free-for-all; no direct DB writes from actors; no unreviewed new source scale-out. |
| `03-judge-evals` | Build the first real judge pipeline, auditable verdict receipts, deterministic eval corpus, and junk/gem filtering that can plug into matching through ports. | No hidden LLM calls outside ports; no unverifiable benchmark claims. |
| `04-demand-matching` | Replace/augment keyword matching with judge/pgvector-aware matching, implement match lifecycle/strictness behavior, and emit notification-ready match events. | No direct coupling to judge internals; no notification side effects before a channel owner exists. |
| `05-transactions-billing` | Add lease expiry/release automation, cancellation/dispute basics, exchange notifications, and exact pickup-location disclosure controls. | No Stripe/payments unless explicitly re-scoped; no bypass of participant-only authorization. |
| `06-mobile-expo` | Polish the existing product loop: upload/photo UX once supply contracts exist, empty/error/loading states, pickup coordination UX, accessibility, and web/native parity. | No local Xcode/Android builds; no server routes in `apps/mobile`. |
| `07-web-gtm` | Finish the marketing surface independently from product runtime: waitlist reality, SEO/metadata, analytics decision, accessibility, and performance. | No product backend in `apps/web`; no raw scraped PII in marketing/SEO. |

Cross-track sequencing rules for the overnight wave:

1. Supply owns server-side image ingestion and storage contracts; Mobile consumes those contracts but does not invent a parallel upload shape.
2. Judge and Demand integrate through ports/contracts only. If a contract change is required, stop and escalate for a tiny standalone contract PR instead of editing frozen contracts inside a feature branch.
3. Transactions may consume outbox/ledger primitives but must not edit identity/ledger internals.
4. Web/GTM may iterate on marketing, but product behavior remains in `apps/mobile` + `apps/api`.
5. Do not start Wave 2 unified migrations/master sagas until these completion tracks merge and a human explicitly opens the integration gate.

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
