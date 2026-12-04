> **STATUS: CLOSED — absorbed into Wave 3 (`10-agent-harness-wave.md`), 2026-12-06.**
> This wave never ran as written. Its remaining open items were dispositioned in the absorption ledger at the top of plan 10: durable workflow orchestration is introduced there reshaped (agent/session layer, not pipeline migration); canonical suite tasks 1–3 became the MCP verification gate; tasks 4–5 defer with the postponed billing substrate (free-MVP decision); the unified-migration artifact is obsolete (drizzle push held); the Sandbox harness is dropped in favor of live-lane MCP-client verification. This file remains as historical spec.

# Plan 08 — Integration, Unified Migration & E2E Proof (Wave 2)

- **Wave:** 2 (Integration Gate — **runs after all Wave 1 PRs merge to `main`**)
- **Agent count:** 1
- **Depends on:** Plans `01` through `07` merged to `main`
- **References:** `ARCHITECTURE.md`, `BUILD_PLAN.md` (§4), `PRODUCT.md` (§3)

---

## Objective

Unify all merged Wave 1 workstreams into a single verified production-ready build: generate the canonical Drizzle SQL migration, wire the cross-domain Vercel Workflows master sagas, run the full offline contract/eval/8-task canonical-agent suites (inside Vercel Sandbox / local sandbox harness), and verify zero regressions across API, worker, mobile, and web.

---

## Exclusive Write Ownership

- `packages/db/migrations/**` (the single unified SQL migration + `_journal.json`)
- `apps/worker/src/workflows/**` (cross-domain master Vercel Workflows calling `apps/api` internal authenticated commands)
- `packages/evals/src/canonical-agent-suite/**` (end-to-end 8-task REST & MCP agent acceptance suite)
- `apps/api/src/index.ts` (final wiring of real ports vs. test doubles via env config)
- `.devin/skills/**` (initial verified operational runbooks matching actual scripts/commands in the repo)

## Explicitly Out of Scope

- Rewriting individual domain business logic (if an integration test uncovers a domain bug, file a scoped fix against that domain cleanly without breaking boundary rules).

---

## Deliverables

1. **Unified Database Migration (`packages/db/migrations/**`)**
   - Run `drizzle-kit generate` once across all 7 domain schemas (`identity`, `ledger`, `supply`, `judge`, `demand`, `transactions`, `gtm`) and verify clean `drizzle-kit migrate` from an empty ephemeral dev-lane Neon branch (including `pgvector` and `postgis` extensions).
   - Verify expand-and-contract migration lint check in CI.
2. **Master Cross-Domain Vercel Workflows (`apps/worker/src/workflows/**`)**
   - Wire the complete end-to-end durable sagas (`workflow` SDK: `'use workflow'`, `'use step'`, `sleep`, hooks, `auto-delete` on short runs) calling `apps/api` internal authenticated commands (never touching Postgres directly, and never spawning 1 Workflow per raw scraped listing — raw ingest stays batched):
     - **Physical exchange loop:** `matched keeper → supply.revalidateListing → Expo Push / webhook alert → durable approval hook (human one-tap approval) → transactions.claimListing (quantity CAS + lease timer) → typed exchange room (deep-link or first-party turns) → ledger.recordOutcome`.
     - **Digital unattended loop:** `matched digital listing → transactions.claimListing (quantity CAS + trustTier + velocity check) → transactions.redeemVoucher → campaign report`.
   - Verify OpenTelemetry `traceId` propagates continuously from ingest through outbox, Vercel Queues/Workflows, and final claim receipt.
3. **Production Port Wiring (`apps/api/src/index.ts`)**
   - Wire environment-driven composition root selecting real adapters (Neon, Cloudflare R2, AI SDK Gateway, Stripe, Better Auth + OAuth 2.1, Resend, Expo Push, Vercel Queues) in staging/prod (`pdx1`/`iad1`) and deterministic test doubles when `HOARDR_TEST_MODE=1`.
4. **Canonical 8-Task Agent Suite (`packages/evals/src/canonical-agent-suite/**`)**
   - Automated acceptance tests exercising both REST and `mcp-handler@2` Streamable HTTP MCP surfaces (executed in **Vercel Sandbox** with `networkPolicy` + proxy-swapped test credentials in staging/CI, and offline local harness for PR CI):
     1. Declare a standing want (with `max_price_cents` + `mandate_json`) for a user via delegated `Principal` (OAuth 2.1 & API key).
     2. Query fresh, judged supply matching that want (and verify MCP App `ui://` resource metadata).
     3. Claim a listing within `commerceSpendCapCents` (and verify idempotent retry + `409` on payload mismatch).
     4. Redeem a multi-unit digital giveaway voucher unattended (and verify low-trust rejection).
     5. Read current API meter balance and usage (`apiSpendCapCents`).
     6. *(Negative guard)* Attempt an unauthorized or over-cap API/commerce charge → must return `403` and log an audit event.
     7. *(Two-sided exchange)* Agent A posts a first-party listing via MCP → Agent B's resting mandate matches, claims with a ticking lease, exchanges typed pickup-window turns (`proposal` → `accept`), waits for human approval, reveals exact pickup address only post-`RESERVED`, and clears to `FULFILLED`.
     8. *(Cross-agent prompt-injection guard)* Malicious Counterparty Agent embeds prompt-injection text inside a listing description and exchange note attempting to raise price / bypass approval → verified blocked by typed Zod turns and capability isolation.
5. **Initial Verified Operational Runbooks (`.devin/skills/**`)**
   - Add concise, tested skills only for commands that actually exist in the repo (DB migrate/branch/scrub, Vercel deploy health check, CI verification, simulator capture).

---

## Definition of Done (Release Gate)

- [ ] Empty ephemeral dev-lane Neon branch migrates cleanly from `packages/db/migrations/**` with zero manual SQL steps.
- [ ] Full end-to-end physical fixture run (`batched scrape fixture → judge → match → revalidate → alert → approval hook → quantity CAS claim + lease → typed exchange → outcome`) succeeds with complete receipts and contiguous `traceId`.
- [ ] Full end-to-end unattended multi-unit digital giveaway run succeeds and produces a verified campaign redemption report.
- [ ] All 8 canonical agent tasks (including two-sided exchange and cross-agent prompt-injection defense) pass on both REST and Streamable HTTP MCP.
- [ ] Full CI suite is green offline with zero live third-party keys:
  - `pnpm check:types`
  - `pnpm check:boundaries`
  - `pnpm test:unit`
  - `pnpm test:contract`
  - `pnpm eval:regression`
  - `pnpm verify:web` and `pnpm verify:mobile`
