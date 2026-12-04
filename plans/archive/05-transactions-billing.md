# Plan 05 — Transactions, Exchange Rooms, Redemption & Billing (Wave 1)

- **Wave:** 1 (Parallel — runs after Wave 0 merges)
- **Depends on:** `00-foundation-spine.md`
- **References:** `PRODUCT.md` (§2), `ARCHITECTURE.md` (§5–§10, ADR-4, ADR-5), `BUILD_PLAN.md` (§1)

---

## Objective

Implement the `transactions` domain: quantity-aware CAS-protected claims (with `settlement_id` grouping FK and first-class `lease_expires_at`), typed exchange rooms (`contact_threads` + structured `contact_messages` turns with progressive PII disclosure), scraped-supply deep-link bridge, unattended multi-unit digital giveaway redemptions with anti-Sybil gating, promoter giveaway campaigns, and atomic Postgres + Stripe platform/ad metering (`MeterPort`, cleanly separated from future peer-to-peer commerce escrow).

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
     - `settlements` (`id`, `status`, `created_at`) — forward-compatible grouping parent for single- or multi-leg claims/barter rings.
     - `claims` (`id`, `settlement_id`, `listing_id`, `match_id`, `claimant_user_id`, `initiated_by_actor_id`, `kind: physical | digital`, `agreed_price_cents` default `0`, `status: PROPOSED | AWAITING_APPROVAL | RESERVED | CONTACTING | FULFILLED | RELEASED | FAILED | DISPUTED`, `version`, `lease_expires_at`, `verified_at`, `idempotency_key`).
     - `redemptions` (`id`, `claim_id`, `campaign_id`, `code_or_payload_encrypted`, `redeemed_at`, `verified_at`).
     - `contact_threads` & `contact_messages` (typed exchange room: `kind: text | proposal | counter | accept | handoff_confirm | needs_input`, `payload_json`, `sender_actor_type: human | external_agent | system`; PII fields segregated and exact pickup address/contact unlocked only after `RESERVED` + human approval).
     - `campaigns` & `budget_pools` (`id`, `owner_id`, `total_cents`, `reserved_cents`, `spent_cents`, `hard_cap_cents`, `status`) — strictly for platform/promoter metering, kept separate from future buyer→seller commerce escrow (`settlement_payments`).
     - `charges` (`id`, `pool_id`, `actor_id`, `command_name`, `amount_cents`, `idempotency_key`, `status`).
2. **Concurrency-Safe Claim, Lease & Typed Exchange Engine (`domains/transactions/claims.ts`)**
   - **Quantity-aware atomic reservation:** Optimistic CAS (`version`) + atomic `quantity_remaining = quantity_remaining - 1 WHERE quantity_remaining > 0` so single-unit listings yield **exactly one winner** (loser receives typed `ALREADY_CLAIMED`), while multi-unit digital campaigns and future multi-quantity listings support N concurrent claims cleanly.
   - **First-class leases (`lease_expires_at`):** Every `AWAITING_APPROVAL`, `RESERVED`, and `CONTACTING` claim carries a ticking lease; expired leases auto-release inventory back to `listings.quantity_remaining` and reject late mutations with `LEASE_EXPIRED`.
   - **Physical claims:** Enforce `humanApproval: required` (pause in `AWAITING_APPROVAL` until one-tap human confirmation) and validate against `Principal.commerceSpendCapCents`.
   - **Scraped-supply contact bridge (ADR-5):** Generates verified external deep-link + prefilled message template + claim-confirmation callback.
   - **First-party & agent↔agent exchange room:** Spins up a `contact_thread` scoped to the claim; `transactions.postExchangeTurn` validates typed Zod turn payloads (`proposal`, `counter`, `accept`, `handoff_confirm`, `needs_input`), computes deterministic pickup-window overlap when resting mandates exist, and enforces progressive PII disclosure.
3. **Unattended Digital Redemption & Anti-Sybil Gate (`domains/transactions/redemptions.ts`)**
   - Digital giveaways execute `claim (decrement quantity_remaining) → reserve pool → issue/deliver code → verify redemption → emit campaign report` unattended.
   - Enforces minimum `Principal.trustTier` + per-account and per-key sliding-window velocity caps; low-trust or velocity-exceeded requests fail with typed `TRUST_TIER_REQUIRED` or `CAP_EXCEEDED` and emit audit events.
4. **Metering & Channels Ports (`ports/metering`, `ports/channels`)**
   - `MeterPort` backed by atomic Postgres row locking (`SELECT ... FOR UPDATE` on `budget_pools`) with `check`, `reserve`, `settle`, `release`, and `readUsage` (ADR-4), validating against `Principal.apiSpendCapCents`.
   - Stripe adapter for funding pools, metered API key billing, checkout sessions, and webhook reconciliation.
   - `ChannelPort` backed by Resend for transactional emails (giver reply notifications, lease-expiry warnings, redemption receipts, campaign reports) — strictly consented channels only.
5. **Routes, MCP & Workflows (`routes/transactions.ts`, `worker/tasks/transactions/**`)**
   - Mount `transactions.claimListing`, `transactions.approveClaim`, `transactions.postExchangeTurn`, `transactions.listPendingExchanges`, `transactions.confirmPickup`, `transactions.redeemVoucher`, `transactions.createCampaign`, `transactions.getCampaignReport`, `transactions.readUsage`.
   - Vercel Workflows / scheduled tasks (`apps/worker/src/tasks/transactions/**`) for approval/claim lease timeouts (releasing stale reservations and restoring `quantity_remaining`) and campaign redemption rollups.

---

## Definition of Done

- [ ] Schema pushes cleanly to the dev-lane Neon database (`pnpm db:push:dev`).
- [ ] Unit & contract tests prove:
  - Parallel concurrent claim calls on a `quantity_remaining = 1` listing yield exactly 1 winner and 1 `ALREADY_CLAIMED`; on a `quantity_remaining = 3` digital campaign yield 3 winners and 1 `ALREADY_CLAIMED`.
  - Expired `lease_expires_at` releases the reservation, restores `quantity_remaining`, and returns `LEASE_EXPIRED` on late confirmation.
  - Typed exchange turns (`proposal` / `counter` / `accept` / `handoff_confirm`) validate via Zod, hide exact pickup PII prior to `RESERVED` + approval, and allow ephemeral external agents to pull state via `listPendingExchanges`.
  - Retrying a claim/charge with the same `idempotencyKey` returns the prior receipt; mismatched payload returns `409 IDEMPOTENCY_CONFLICT`.
  - Physical claim requires human approval; digital claim runs unattended only when `trustTier` and velocity caps pass (low-trust key is blocked with `TRUST_TIER_REQUIRED`).
  - Atomic `MeterPort` prevents over-drafting a `budget_pool` under concurrent reservations; unauthorized or over-cap charge returns `403` and logs an audit event.
- [ ] `pnpm check:types && pnpm check:boundaries` pass offline with Stripe/Resend test doubles.
