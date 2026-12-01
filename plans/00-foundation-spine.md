# Plan 00 — Foundation & Contract Spine (Wave 0)

- **Wave:** 0 (Sequential Gate — **must merge to `main` before Wave 1 starts**)
- **Agent count:** 1
- **References:** `ARCHITECTURE.md`, `BUILD_PLAN.md`

---

## Objective

Bootstrap the 4-package modular monolith, freeze all shared contracts and port interfaces, pre-install core dependencies, and wire empty domain stubs so all 7 Wave 1 agents can work in parallel with zero merge conflicts.

---

## Exclusive Write Ownership

- Root workspace & tooling: `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `turbo.json`, `tsconfig.base.json`, `docker-compose.yml`, `eslint.config.*`, `.dependency-cruiser.*`, `.github/workflows/**`
- Frozen shared contracts: `packages/contracts/**`
- DB harness & stubbed barrels: `packages/db/package.json`, `packages/db/drizzle.config.ts`, `packages/db/src/client.ts`, `packages/db/src/schema/index.ts`, plus empty stub files for `packages/db/src/schema/{identity,ledger,supply,judge,demand,transactions,gtm}.ts`
- Core ports & test doubles: `packages/core/package.json`, `packages/core/src/ports/interfaces.ts`, `packages/core/src/ports/test-doubles.ts`, `packages/core/src/tx.ts`
- API shell & middleware gates: `apps/api/package.json`, `apps/api/src/index.ts`, `apps/api/src/app.ts`, `apps/api/src/middleware/{auth,trace,idempotency,errors}.ts`, `apps/api/src/mcp/registry.ts`, `apps/api/src/routes/index.ts`, plus empty stub route modules for all 7 domains
- App skeletons (`package.json` + base config only): `apps/{worker,actors,mobile,web}/package.json`, `packages/evals/package.json`

## Explicitly Out of Scope

- Implementing business logic inside any domain (`identity`, `ledger`, `supply`, `judge`, `demand`, `transactions`, `gtm`) — leave clean typed stubs only.
- Implementing real vendor adapters (R2, Stripe, Resend, AI SDK, Better Auth) — provide port interfaces and in-memory test doubles only.

---

## Deliverables

1. **Monorepo & Local Postgres**
   - pnpm + Turborepo workspace (`packages/{contracts,db,core,evals}`, `apps/{api,worker,actors,mobile,web}`).
   - `docker-compose.yml` running Postgres with `pgvector` and `postgis` extensions pre-enabled.
   - Pre-installed pinned dependencies (`hono`, `@hono/zod-openapi`, `@modelcontextprotocol/sdk`, `zod`, `drizzle-orm`, `postgres`, `ai`, `better-auth`, `stripe`, `resend`, `@trigger.dev/sdk`, `@aws-sdk/client-s3`, `vitest`, `playwright`) so Wave 1 agents do not collide on `pnpm-lock.yaml`.
2. **Enforced Boundary Linting (`pnpm check:boundaries`)**
   - `eslint-plugin-boundaries` + `dependency-cruiser` rules with actionable repair diagnostics:
     - No cross-domain imports (`domains/A` cannot import `domains/B`).
     - No direct vendor imports inside `packages/core/src/domains/**` (must go through `ports/`).
     - `apps/worker`, `apps/actors`, `apps/mobile`, and `apps/web` cannot import `packages/core` or `packages/db`.
3. **Frozen `packages/contracts/**`**
   - Branded IDs (`UserId`, `AgentId`, `ListingId`, `ClusterId`, `WantId`, `MatchId`, `ClaimId`, `SettlementId`, `PolicyVersionId`, `CampaignId`, `IdempotencyKey`).
   - Unified `Principal` type (`actorId`, `actorType`, `onBehalfOfUserId?`, `scopes`, `spendCapCents?`, `trustTier`).
   - Standard typed `DomainError` codes (`LISTING_GONE`, `LISTING_STALE`, `ALREADY_CLAIMED`, `CAP_EXCEEDED`, `TRUST_TIER_REQUIRED`, `IDEMPOTENCY_CONFLICT`, `POLICY_BLOCKED`).
   - Zod request/response schemas and named command/query definitions for all 7 domains (`identity`, `ledger`, `supply`, `judge`, `demand`, `transactions`, `gtm`) + webhook event schemas.
   - Typed HTTP client generator script (from OpenAPI / Hono RPC) usable by `apps/mobile`, `apps/web`, and `apps/worker`.
4. **API Shell & Thin MCP Adapter**
   - Hono OpenAPI app (`apps/api/src/app.ts`) mounting all 7 pre-wired route stubs + `/openapi.json` + `/health`.
   - Sender gate (`Principal` resolver interface), Zod schema gate, `traceId` OpenTelemetry propagation middleware, and typed error-to-HTTP mapper.
   - Thin ~50-line MCP tool registry (`apps/api/src/mcp/registry.ts`) wrapping `@modelcontextprotocol/sdk` from the same Zod contracts.
5. **Port Interfaces & Test Doubles**
   - Interfaces + deterministic in-memory test doubles for `StoragePort`, `MeterPort`, `JudgeModelPort`, `AuthPort`, `RealtimePort`, `ChannelPort`, and `Clock`.

---

## Definition of Done (Verification Gate)

- [ ] `docker compose up -d` starts Postgres with `pgvector` and `postgis` verified.
- [ ] `pnpm check:types` passes across all packages and apps.
- [ ] `pnpm check:boundaries` passes — and a unit test confirms deliberate cross-domain, direct-DB-from-worker, and direct-vendor-in-domain imports **fail** with clear repair messages.
- [ ] One smoke route + one smoke MCP tool serve the same Zod contract and reject invalid input and missing scopes.
- [ ] All CI checks pass offline with zero live API keys.
