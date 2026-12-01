# Plan 01 — Identity, Ledger & Realtime (Wave 1)

- **Wave:** 1 (Parallel — runs after Wave 0 merges)
- **Depends on:** `00-foundation-spine.md`
- **References:** `ARCHITECTURE.md` (§5–§9), `PLAN_REBUILD.md` (§2–§3)

---

## Objective

Implement user/agent identity and delegated authorization (`Principal`), the append-only audit ledger (`outbox_events`, `command_receipts`, `trajectories`, `outcome_events`, `why_memory`), the direct-connection Postgres transactional outbox drainer, and the SSE + Expo Push invalidation layer.

---

## Exclusive Write Ownership

- `packages/core/src/domains/identity/**`
- `packages/core/src/domains/ledger/**`
- `packages/core/src/ports/auth/**`
- `packages/core/src/ports/realtime/**`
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
   - Tables: `users`, `agents`, `delegations`, `api_keys` (hashed secrets + scopes + expiry), `trust_tiers`.
   - Commands: register agent, create/revoke delegation ("my agent acts on behalf of me"), mint/revoke scoped API key, promote/demote trust tier.
   - Direct PII columns segregated into dedicated fields/tables so eval-branch scrubbing stays clean.
2. **Auth Port (`ports/auth`)**
   - Better Auth session verification for humans + scoped API key / signed internal worker token / HMAC webhook verification → resolves into one `Principal` object.
3. **Ledger Domain (`domains/ledger`, `schema/ledger.ts`)**
   - Append-only tables:
     - `outbox_events` (`id`, `event_type`, `trace_id`, `status: PENDING | PUBLISHED | DEAD_LETTER`, `payload`, `created_at`)
     - `command_receipts` (unique on `(caller_scope, command_name, idempotency_key)`, stores `input_hash`, `status`, `response_json`)
     - `trajectories` (compact metadata + R2 key pointer for full transcripts — never store large blobs in Postgres)
     - `outcome_events` (`claimed`, `passed`, `gone`, `redeemed`, `replied`)
     - `why_memory` (policy promotion audit log)
   - Idempotency enforcement service: exact retry returns prior receipt; mismatched `input_hash` returns `409 IDEMPOTENCY_CONFLICT`.
   - TTL archival/cleanup query helper for old `outbox_events` and `trajectories`.
4. **Transactional Outbox Drainer & Realtime (`apps/api/src/realtime/**`, `ports/realtime`)**
   - Direct non-pooled Postgres connection running `LISTEN outbox_events` + 5-second `FOR UPDATE SKIP LOCKED` fallback sweep with retry/dead-letter handling.
   - Dispatches outbox events to:
     - SSE invalidation stream (`{ topic, resourceId, updatedAt, traceId }`) for connected Expo/web/agent clients.
     - HMAC-SHA256 signed webhook deliveries.
     - Expo Push adapter (`ports/realtime`) for keeper alerts.
5. **Routes & MCP (`routes/identity.ts`, `routes/ledger.ts`)**
   - Mount identity & ledger commands/queries + SSE subscription endpoint + audit/receipt lookup endpoints.

---

## Definition of Done

- [ ] Schema pushes cleanly to Docker Postgres (`drizzle-kit push`).
- [ ] Unit & contract tests prove:
  - Human session, agent key, and delegated agent-on-behalf-of-human all resolve to accurate `Principal` objects; revoked keys fail `401`/`403`.
  - Exact idempotent retry returns the stored receipt; same key with different input returns `409 IDEMPOTENCY_CONFLICT`.
  - Atomic transaction writes domain state + `outbox_events`; drainer delivers via `LISTEN/NOTIFY` and recovers missed events via `SKIP LOCKED` sweep after simulated crash.
  - HMAC webhook signature verification passes.
- [ ] `pnpm check:types && pnpm check:boundaries` pass with zero live API keys.
