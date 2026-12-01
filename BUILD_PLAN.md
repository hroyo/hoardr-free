# BUILD_PLAN — v0 Stack, CI Contract & Execution Hub

High-level technical pins, startup run-rate, CI verification contract, and links to the non-overlapping execution sub-plans in [`plans/`](./plans/README.md).
- Product & eval spec: [`PRODUCT.md`](./PRODUCT.md)
- System architecture & ADRs: [`ARCHITECTURE.md`](./ARCHITECTURE.md)
- Multi-agent execution plans: [`plans/README.md`](./plans/README.md)

---

## 1. Pinned v0 Stack (Boring Defaults First)

Every external dependency lives behind a thin port in `packages/core/src/ports/`. Niche/early-stage vendors stay off the v0 critical path until measured bottlenecks justify a swap.

| Layer | v0 Pick | Notes |
|---|---|---|
| **API & Agent surface** | Hono + `@hono/zod-openapi` + `@modelcontextprotocol/sdk` | Single Zod source in `packages/contracts` → REST, OpenAPI 3.1, typed client, MCP tools, HMAC webhooks |
| **API hosting** | Fly.io or Railway (persistent container) | API/CLI-managed (zero SSH); runs REST, MCP, SSE, and direct-connection Postgres outbox drainer (ADR-1) |
| **Web & Mobile** | Thin Next.js on Vercel (`apps/web`); Expo (`apps/mobile`) | Clients contain zero domain logic; TanStack Query + SSE/push invalidation |
| **Database** | Neon Postgres (`pgvector` + `PostGIS`) + Drizzle ORM | Scale-to-zero disabled in prod; Docker Compose Postgres for local/CI (ADR-2) |
| **Orchestration** | Trigger.dev Cloud (`apps/worker`) | Durable multi-domain workflows, crons, retries, human-approval `wait.forToken()` |
| **Scraping compute** | Trigger.dev tasks (`impit` HTTP) + Patchright container worker | One HTTP fetcher + one browser runner; static ISP proxy first, residential only on 403/429 |
| **Judge** | Vercel AI SDK (`generateObject` + Zod) via AI Gateway | Deterministic pre-filter first → typed battery on small model → vision/frontier escalation on promise |
| **Metering & billing** | Atomic Postgres ledger + Stripe (behind `MeterPort`) | `SELECT ... FOR UPDATE` on `budget_pools`/`charges` (ADR-3); zero external metering blockers |
| **Object store** | Cloudflare R2 (S3-compatible) | Photos, raw scrape payloads, full trajectory transcripts — egress-free |
| **Auth** | Better Auth (humans) + scoped API keys (agents) | Resolves to one delegated `Principal` in `packages/contracts` |
| **Email & Push** | Resend (transactional email) + Expo Push (FCM/APNs) | Keeper alerts, giveaway receipts, giver reply notifications |
| **Analytics & Tracing** | PostHog (API-queryable) + OpenTelemetry structured logs | Funnel metrics + end-to-end `traceId` across API, outbox, worker, and actors |
| **Verification** | Vitest + Playwright (web) + local Simulator / EAS Simulators (mobile) | Zero live third-party credentials required for core CI |

### Startup Run-Rate (**~$70–170/mo**)

- Fly.io / Railway (`apps/api` + occasional browser worker): ~$10–25
- Neon Postgres (always-on starter): ~$15–20
- Trigger.dev Cloud: ~$10–30
- Vercel (`apps/web`): $0–20
- Cloudflare R2: ~$0–5
- Proxies + LLM judge usage: ~$15–40
- Expo paid plan + remote simulator minutes *(optional — local `simctl`/`adb` is $0)*: ~$20–30

### Explicitly Deferred / Not Carried Forward

- **Dropped:** Workflow SDK (replaced by Trigger.dev), multi-store soup (SQLite×3 + Blob×4 + SingleStore → one Postgres), self-hosted BullMQ/VPS/SSH boxes, L402/Lightning, Airflow.
- **Deferred off v0 critical path:** Custom `contract-kit` codegen, async CQRS projections, custom client `OrderedReplica` epoch sync, barter `offer` payloads, multi-way ring clearing, and niche early-stage vendors (Jev, Limitr, Egbe, treg, Hurdle).

---

## 2. Supply Source Tiers (SF Launch)

| Tier | Sources | Method | v0 Status |
|---|---|---|---|
| **Tier 1 (Public)** | Craigslist free (+materials, curb alerts) · Trash Nothing / Freecycle API · r/SFlist + r/sanfrancisco | Plain HTTP / `impit` adapters | **v0 launch inventory** |
| **Tier 2 (Walled)** | Facebook Marketplace · Nextdoor · OfferUp · Buy Nothing FB groups | Patchright + residential proxies | **Explicit per-source legal/ToS decision — post-v0** |
| **Digital lane** | Promoter giveaway campaigns (credits, coupons, compute) · public perk feeds | First-party intake API + light adapters | **v0 Wave 1 (`05-transactions-billing`)** |
| **Skip** | Buy Nothing app · Ring Neighbors · closed Discords · IG/X curb accounts | — | Out of scope |

---

## 3. Execution Workstreams

All implementation work is decomposed into **9 non-overlapping sub-plans** across 3 waves (see [`plans/README.md`](./plans/README.md) for ownership globs and anti-conflict rules):

- **Wave 0 (Sequential Gate):** [`00-foundation-spine.md`](./plans/00-foundation-spine.md) — monorepo, boundary-lint, frozen contracts, port stubs.
- **Wave 1 (7 Parallel Tracks — Zero File Overlap):**
  - [`01-identity-ledger-realtime.md`](./plans/01-identity-ledger-realtime.md) — Auth, `Principal`, ledger, outbox drainer, SSE/push.
  - [`02-supply-actors.md`](./plans/02-supply-actors.md) — Supply domain, 3-tier dedupe, freshness/takedown, R2, Tier-1 scrapers.
  - [`03-judge-evals.md`](./plans/03-judge-evals.md) — Spend-ladder judge, AI SDK port, `policy_versions`, `packages/evals` gate.
  - [`04-demand-matching.md`](./plans/04-demand-matching.md) — Wants, PostGIS + pgvector match search, worth explanations.
  - [`05-transactions-billing.md`](./plans/05-transactions-billing.md) — CAS claims, deep-link bridge + DMs, digital redemptions, Stripe/Postgres metering.
  - [`06-mobile-expo.md`](./plans/06-mobile-expo.md) — Thin Expo app, keeper cards, receipts, claim/approval flows, giver composer.
  - [`07-web-gtm.md`](./plans/07-web-gtm.md) — GTM domain, zero-PII SEO heatmaps, thin Next.js web app.
- **Wave 2 (Integration Gate):** [`08-integration-e2e.md`](./plans/08-integration-e2e.md) — unified Drizzle migration, master Trigger.dev sagas, canonical 6-task agent suite, full CI sign-off.

---

## 4. Loop Discipline & CI Verification Contract

- **Verification sets ship speed.** Every sub-plan ships runnable proof artifacts, not verbal claims.
- **Nothing self-edits live.** Poll cadences, strictness, match weights, and judge thresholds read from `policy_versions` and promote only via held-out eval gates with `why_memory` records.
- **Official stack skills installed before scaffolding.** Wave 0 (`plans/00-foundation-spine.md`) installs verified first-party skills (`expo/skills`, `vercel-labs/agent-skills`, `vercel/ai`, `neondatabase/agent-skills`, `better-auth/skills`, `triggerdotdev/skills`, `stripe/ai`, `yusukebe/hono-skill`, `resend/resend-skills`, `posthog`) into `skills-lock.json` before any code is scaffolded. Repo-specific operational skills are added incrementally in Wave 2.

Every PR runs the same deterministic offline verification loop with **zero live third-party credentials**:

| Command | Proves |
|---|---|
| `pnpm check:types` | TypeScript compilation across all packages and apps |
| `pnpm check:boundaries` | Package DAG, zero cross-domain imports, zero direct vendor imports in domains |
| `pnpm test:unit` | Domain state machines, CAS concurrency, pre-filters, worth math, capability isolation |
| `pnpm test:contract` | Replayed feed fixtures, REST/MCP parity, idempotency (`409`), sender/schema gates against Docker Postgres |
| `pnpm eval:regression` | Golden regression fixtures + deterministic/rubric trajectory checks |
| `pnpm verify:web` / `pnpm verify:mobile` | Playwright screenshots for `apps/web` PRs; simulator capture for `apps/mobile` PRs |
