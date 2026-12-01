# Plan 05 — Transactions, Contact, Redemption & Billing (Wave 1)

- **Wave:** 1 (Parallel — runs after Wave 0 merges)
- **Depends on:** `00-foundation-spine.md`
- **References:** `PLAN_REBUILD.md` (§2), `ARCHITECTURE.md` (§5–§10, ADR-3, ADR-4), `BUILD_PLAN.md` (§1)

---

## Objective

Implement the `transactions` domain: CAS-protected claims (with `settlement_id` grouping FK), scraped-supply deep-link contact bridge + native first-party DM threads, unattended digital giveaway redemptions with anti-Sybil gating, promoter giveaway campaigns, and atomic Postgres + Stripe metering (`MeterPort`).

---

## Exclusive Write Ownership

- `packages/core/src/domains/transactions/**`
- `packages/core/src/ports/metering/**`
- `packages/core/src/ports/channels/**`
- `packages/db/src/schema/transactions.ts`
- `apps/api/src/routes/transactions.ts`
- `apps/worker/src/tasks/transactions/**`

## Read-Only Dependencies

- `packages/contracts/**` (frozen — do not modify)
- `packages/db/src/client.ts`, `packages/core/src/tx.ts`, `packages/core/src/ports/interfaces.ts`

## Do Not Touch

- Any other domain folder, `packages/db/src/schema/index.ts`, `apps/api/src/routes/index.ts`, root `package.json`, or SQL migration files.

---

## Deliverables

1. **Transactions Schema (`schema/transactions.ts`)**
   - Tables:
     - `settlements` (`id`, `status`, `created_at`) — forward-compatible grouping parent for claims.
     - `claims` (`id`, `settlement_id`, `listing_id`, `match_id`, `claimant_user_id`, `initiated_by_actor_id`, `kind: physical | digital`, `status: PROPOSED | AWAITING_APPROVAL | RESERVED | CONTACTING | FULFILLED | RELEASED | FAILED | DISPUTED`, `version`, `verified_at`, `idempotency_key`).
     - `redemptions` (`id`, `claim_id`, `campaign_id`, `code_or_payload_encrypted`, `redeemed_at`, `verified_at`).
     - `contact_threads` & `contact_messages` (for first-party native DMs and deep-link claim tracking; message bodies segregated for PII scrubbing).
     - `campaigns` & `budget_pools` (`id`, `owner_id`, `total_cents`, `reserved_cents`, `spent_cents`, `hard_cap_cents`, `status`).
     - `charges` (`id`, `pool_id`, `actor_id`, `command_name`, `amount_cents`, `idempotency_key`, `status`).
2. **Concurrency-Safe Claim & Approval Engine (`domains/transactions/claims.ts`)**
   - Optimistic CAS (`version`) + unique active-claim constraint per listing so two concurrent claims yield **exactly one winner** (loser receives typed `ALREADY_CLAIMED`).
   - Physical claims enforce `humanApproval: required` (pause in `AWAITING_APPROVAL` until one-tap human confirmation).
   - Scraped-supply contact bridge (ADR-4): generates verified external deep-link + prefilled message template + claim-confirmation callback; native DM thread created for first-party listings.
3. **Unattended Digital Redemption & Anti-Sybil Gate (`domains/transactions/redemptions.ts`)**
   - Digital giveaways execute `claim → reserve pool → issue/deliver code → verify redemption → emit campaign report` unattended.
   - Enforces minimum `Principal.trustTier` + per-account and per-key sliding-window velocity caps; low-trust or velocity-exceeded requests fail with typed `TRUST_TIER_REQUIRED` or `CAP_EXCEEDED` and emit audit events.
4. **Metering & Channels Ports (`ports/metering`, `ports/channels`)**
   - `MeterPort` backed by atomic Postgres row locking (`SELECT ... FOR UPDATE` on `budget_pools`) with `check`, `reserve`, `settle`, `release`, and `readUsage` (ADR-3).
   - Stripe adapter for funding pools, metered API key billing, checkout sessions, and webhook reconciliation.
   - `ChannelPort` backed by Resend for transactional emails (giver reply notifications, redemption receipts, campaign reports) — strictly consented channels only.
5. **Routes, MCP & Workflows (`routes/transactions.ts`, `worker/tasks/transactions/**`)**
   - Mount `transactions.claimListing`, `transactions.approveClaim`, `transactions.confirmPickup`, `transactions.redeemVoucher`, `transactions.sendMessage`, `transactions.createCampaign`, `transactions.getCampaignReport`, `transactions.readUsage`.
   - Trigger.dev tasks for approval timeouts (releasing stale reservations) and campaign redemption rollups.

---

## Definition of Done

- [ ] Schema pushes cleanly to Docker Postgres (`drizzle-kit push`).
- [ ] Unit & contract tests prove:
  - Parallel concurrent claim calls on the same listing yield exactly 1 winner and 1 `ALREADY_CLAIMED`.
  - Retrying a claim/charge with the same `idempotencyKey` returns the prior receipt; mismatched payload returns `409 IDEMPOTENCY_CONFLICT`.
  - Physical claim requires human approval; digital claim runs unattended only when `trustTier` and velocity caps pass (low-trust key is blocked with `TRUST_TIER_REQUIRED`).
  - Atomic `MeterPort` prevents over-drafting a `budget_pool` under concurrent reservations; unauthorized charge attempt returns `403` and logs an audit event.
- [ ] `pnpm check:types && pnpm check:boundaries` pass offline with Stripe/Resend test doubles.
