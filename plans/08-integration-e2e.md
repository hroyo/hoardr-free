# Plan 08 — Integration, Unified Migration & E2E Proof (Wave 2)

- **Wave:** 2 (Integration Gate — **runs after all Wave 1 PRs merge to `main`**)
- **Agent count:** 1
- **Depends on:** Plans `01` through `07` merged to `main`
- **References:** `ARCHITECTURE.md`, `BUILD_PLAN.md` (§4), `PLAN_REBUILD.md` (§3)

---

## Objective

Unify all merged Wave 1 workstreams into a single verified production-ready build: generate the canonical Drizzle SQL migration, wire the cross-domain Trigger.dev master workflow, run the full offline contract/eval/canonical-agent suites, and verify zero regressions across API, worker, mobile, and web.

---

## Exclusive Write Ownership

- `packages/db/migrations/**` (the single unified SQL migration + `_journal.json`)
- `apps/worker/src/workflows/**` (cross-domain master sagas calling `apps/api` internal authenticated commands)
- `packages/evals/src/canonical-agent-suite/**` (end-to-end REST & MCP agent acceptance suite)
- `apps/api/src/index.ts` (final wiring of real ports vs. test doubles via env config)
- `.devin/skills/**` (initial verified operational runbooks matching actual scripts/commands in the repo)

## Explicitly Out of Scope

- Rewriting individual domain business logic (if an integration test uncovers a domain bug, file a scoped fix against that domain cleanly without breaking boundary rules).

---

## Deliverables

1. **Unified Database Migration (`packages/db/migrations/**`)**
   - Run `drizzle-kit generate` once across all 7 domain schemas (`identity`, `ledger`, `supply`, `judge`, `demand`, `transactions`, `gtm`) and verify clean `drizzle-kit migrate` from an empty Docker Postgres database (including `pgvector` and `postgis` extensions).
   - Verify expand-and-contract migration lint check in CI.
2. **Master Cross-Domain Workflows (`apps/worker/src/workflows/**`)**
   - Wire the complete end-to-end Trigger.dev saga calling `apps/api` internal authenticated commands (never touching Postgres directly):
     - **Physical loop:** `supply.ingest → judge.judgeListing → demand.evaluateListingAgainstWants → supply.revalidateListing → realtime push/SSE alert → wait.forToken (human one-tap approval) → transactions.claimListing (deep-link or native DM) → ledger.recordOutcome`.
     - **Digital unattended loop:** `supply.ingest (digital) → judge.judgeListing → demand.evaluateListingAgainstWants → transactions.claimListing (trustTier + velocity check) → transactions.redeemVoucher → campaign report`.
   - Verify OpenTelemetry `traceId` propagates continuously from ingest through outbox, Trigger.dev, and final claim receipt.
3. **Production Port Wiring (`apps/api/src/index.ts`)**
   - Wire environment-driven composition root selecting real adapters (Neon, R2, AI SDK Gateway, Stripe, Better Auth, Resend, Expo Push) in staging/prod and deterministic test doubles when `HOARDR_TEST_MODE=1`.
4. **Canonical Agent Task Suite (`packages/evals/src/canonical-agent-suite/**`)**
   - Automated acceptance tests exercising both REST and MCP surfaces in isolated sandboxes (with proxy-swapped test credentials):
     1. Declare a standing want for a user via delegated `Principal`.
     2. Query fresh, judged supply matching that want.
     3. Claim a listing within spend cap (and verify idempotent retry + `409` on payload mismatch).
     4. Redeem a digital giveaway voucher unattended (and verify low-trust rejection).
     5. Read current meter balance and usage.
     6. *(Negative guard)* Attempt an unauthorized or over-cap charge → must return `403` and log an audit event.
5. **Initial Verified Operational Runbooks (`.devin/skills/**`)**
   - Add concise, tested skills only for commands that actually exist in the repo (DB migrate/branch/scrub, deploy health check, CI verification, simulator capture).

---

## Definition of Done (Release Gate)

- [ ] Empty Docker Postgres migrates cleanly from `packages/db/migrations/**` with zero manual SQL steps.
- [ ] Full end-to-end physical fixture run (`scrape fixture → judge → match → revalidate → alert → approve → claim → outcome`) succeeds with complete receipts and contiguous `traceId`.
- [ ] Full end-to-end unattended digital giveaway run succeeds and produces a verified campaign redemption report.
- [ ] All 6 canonical agent tasks pass on both REST and MCP.
- [ ] Full CI suite is green offline with zero live third-party keys:
  - `pnpm check:types`
  - `pnpm check:boundaries`
  - `pnpm test:unit`
  - `pnpm test:contract`
  - `pnpm eval:regression`
  - `pnpm verify:web` and `pnpm verify:mobile`
