# Plan 01 — Identity, Ledger & Outbox Delivery (Wave 1)

- **Wave:** 1 (Parallel — runs after Wave 0 merges)
- **Depends on:** `00-foundation-spine.md`
- **References:** `ARCHITECTURE.md` (§5–§9), `PRODUCT.md` (§2–§3)

---

## Objective

Implement user/agent identity and delegated authorization (`Principal` with split API vs. commerce spend caps, Better Auth + OAuth 2.1 for MCP hosts + scoped API keys), the append-only audit ledger (`outbox_events`, `command_receipts`, `trajectories`, `outcome_events`, `why_memory`), and the Vercel Queues + Cron transactional outbox drainer delivering Expo Push notifications and HMAC-signed webhooks.

---

## Exclusive Write Ownership

- `packages/core/src/domains/identity/**`
- `packages/core/src/domains/ledger/**`
- `packages/core/src/ports/auth/**`
- `packages/core/src/ports/realtime/**`
- `packages/core/src/ports/queue/**`
- `packages/db/src/schema/identity.ts`
- `packages/db/src/schema/ledger.ts`
- `apps/api/src/routes/identity.ts`
- `apps/api/src/routes/ledger.ts`
- `apps/api/src/realtime/**`

## Read-Only Dependencies

- `packages/contracts/**` (frozen — do not modify)
- `packages/db/src/client.ts`, `packages/core/src/tx.ts`, `packages/core/src/ports/interfaces.ts`

## Do Not Touch

- Any other domain folder, `packages/db/src/schema/index.ts`, `apps/api/src/routes/index.ts`, root `package.json`, or SQL migration files (`drizzle-kit generate` runs in Wave 2).

---

## Deliverables

1. **Identity Domain (`domains/identity`, `schema/identity.ts`)**
   - Tables: `users`, `agents`, `delegations` (with granular scopes `want:write`, `claim:propose`, `claim:commit_free`, `claim:commit_paid`, `api_spend_cap_cents`, `commerce_spend_cap_cents`, and `delivery_channel: push | webhook | poll`), `oauth_clients` (for consumer MCP hosts like Claude.ai and ChatGPT), `api_keys` (hashed secrets + scopes + expiry), `trust_tiers`.
   - Commands: register agent, create/revoke delegation ("my agent acts on behalf of me"), mint/revoke scoped API key, register webhook endpoint, promote/demote trust tier.
   - Direct PII columns segregated into dedicated fields/tables so eval-branch scrubbing stays clean.
2. **Auth Port (`ports/auth`)**
   - Better Auth session verification for humans + OAuth 2.1 token verification & RFC 9728 Protected Resource Metadata (`withMcpAuth`) for consumer MCP hosts + scoped API key / signed internal worker token / HMAC webhook verification → resolves into one `Principal` object with distinct `apiSpendCapCents` and `commerceSpendCapCents`.
3. **Ledger Domain (`domains/ledger`, `schema/ledger.ts`)**
   - Append-only tables:
     - `outbox_events` (`id`, `event_type`, `trace_id`, `status: PENDING | PUBLISHED | DEAD_LETTER`, `payload`, `created_at`)
     - `command_receipts` (unique on `(caller_scope, command_name, idempotency_key)`, stores `input_hash`, `status`, `response_json`)
     - `trajectories` (compact metadata + R2 key pointer for full transcripts — never store large blobs in Postgres)
     - `outcome_events` (`claimed`, `passed`, `gone`, `redeemed`, `replied`)
     - `why_memory` (policy promotion audit log)
   - Idempotency enforcement service: exact retry returns prior receipt; mismatched `input_hash` returns `409 IDEMPOTENCY_CONFLICT`.
   - TTL archival/cleanup query helper for old `outbox_events` and `trajectories`.
4. **Transactional Outbox Delivery (`ports/queue`, `ports/realtime`, `apps/api/src/realtime/**`)**
   - `QueuePort` backed by `@vercel/queue` (with in-memory test double for offline CI).
   - After an atomic Postgres commit writes domain state + `outbox_events`, enqueue a wake-up job on Vercel Queues; a fallback Cron sweep runs `FOR UPDATE SKIP LOCKED` to recover any missed rows after a crash with retry/dead-letter handling.
   - Outbox consumer dispatches events idempotently to:
     - **Expo Push adapter (`ports/realtime`)** for mobile keeper alerts, approval prompts, and query-key invalidation hints (`{ topic, resourceId, updatedAt, traceId }`).
     - **HMAC-SHA256 signed webhook deliveries** for always-on external agents.
     - **Workflow hooks / triggers** for downstream durable sagas.
5. **Routes & MCP (`routes/identity.ts`, `routes/ledger.ts`)**
   - Mount identity & ledger commands/queries + OAuth 2.1 Protected Resource Metadata route + outbox queue consumer / sweep endpoints + audit/receipt lookup endpoints.

---

## Watch Item (Not v0 Scope)

**auth.md (WorkOS-authored open protocol, https://workos.com/auth-md):** standardizes agent-driven user registration — an agent fetches `/auth.md`, then either presents an ID-JAG verified identity assertion (zero human-in-the-loop) or completes a user-claimed code confirmation, receiving standard scoped OAuth tokens. Directly relevant to Hoardr's agent-native demand thesis (account creation without the human ever opening the app).

v0 design implications to preserve (no extra work now):

- Users must be creatable without a human web session — a credential mediated entirely by an agent. The `users`/`delegations` schema should not assume every user row has completed an interactive sign-in.
- Agent-registered accounts enter at the lowest `trust_tier` always — unattended registration must never be a trust shortcut (Sybil surface).
- Once the OAuth 2.1 provider ships, hosting a static `/auth.md` discovery file is near-zero cost and forward-compatible; implement the verified/claimed flows only when at least one major agent platform ships ID-JAG support.

---

## Definition of Done

- [ ] Schema pushes cleanly to the dev-lane Neon database (`pnpm db:push:dev`).
- [ ] Unit & contract tests prove:
  - Human session, OAuth 2.1 MCP token, scoped agent key, and delegated agent-on-behalf-of-human all resolve to accurate `Principal` objects with separate `apiSpendCapCents` and `commerceSpendCapCents`; revoked keys/tokens fail `401`/`403`.
  - Exact idempotent retry returns the stored receipt; same key with different input returns `409 IDEMPOTENCY_CONFLICT`.
  - Atomic transaction writes domain state + `outbox_events`; queue consumer delivers events and `SKIP LOCKED` sweep recovers missed rows after simulated crash.
  - HMAC webhook signature verification passes.
- [ ] `pnpm check:types && pnpm check:boundaries` pass with zero live API keys.
