# BUILD_PLAN — v0 Stack, CI Contract & Execution Hub

High-level technical pins, startup run-rate, CI verification contract, and links to the non-overlapping execution sub-plans in [`plans/`](./plans/README.md).
- Product & eval spec: [`PRODUCT.md`](./PRODUCT.md)
- System architecture & ADRs: [`ARCHITECTURE.md`](./ARCHITECTURE.md)
- Multi-agent execution plans: [`plans/README.md`](./plans/README.md)
- Cofounder software & GTM factory plan: [`docs/FACTORY.md`](./docs/FACTORY.md)

---

## 1. Pinned v0 Stack (Vercel-Consolidated, Portable Core)

Every external dependency lives behind a thin port in `packages/core/src/ports/`. Compute is consolidated onto **Vercel** (pinned to `pdx1` or `iad1` for ~38% lower compute rates than `sfo1`), while keeping **Cloudflare R2** ($0 egress) and **Expo** (native mobile).

**Lane architecture governs everything below (ADR-2):** dev and prod are parallel deployment lanes of the *same* system, not different architectures. Each lane is a complete duplicate — separate Vercel project, Neon project, workflow runtime instance, env files, secrets, and data. Promotion to prod means deploying the same lane-agnostic code to prod targets; data never migrates between lanes. Lane selection is explicit in scripts (`:dev`/`:prod`), ambiguous commands refuse, and the environment is never ambient.

| Layer | v0 Pick | Notes |
|---|---|---|
| **API & Agent surface** | Hono + `@hono/zod-openapi` + `mcp-handler@2` (`@modelcontextprotocol/server@2`) | Single Zod source in `packages/contracts` → REST, OpenAPI 3.1, typed client, Streamable HTTP MCP (OAuth 2.1 + **MCP Apps** `ui://`), HMAC webhooks |
| **API & Web hosting** | Vercel Functions (Fluid Compute, `pdx1`/`iad1`) + Next.js (`apps/web`) | Standard Web `Request`/`Response` Hono app; zero SSH, preview deployments, instant rollback (ADR-1). **Lane-duplicated (ADR-2):** separate Vercel projects per lane (`hoardr-dev` / `hoardr` prod) — identical code and deploy mechanics in both, distinct env files, domains, and resources |
| **Mobile** | Expo (`apps/mobile`) | Native iOS/Android client (camera, Expo Push, widgets); TanStack Query + Expo Push + foreground refetch (no persistent mobile SSE; ADR-3) |
| **Database** | Neon Postgres (`pgvector` + `PostGIS`, `pdx1`/`iad1`) + Drizzle ORM | **Lane architecture (ADR-2):** separate Neon dev vs. prod projects — dev lane covers local dev, CI (ephemeral branch-per-run), and previews. No Docker/local container harness anywhere. Lane selection explicit in scripts, never ambient env |
| **Orchestration** | Vercel Workflows (`workflow` SDK) + Vercel Queues + Cron (`apps/worker`) | Durable workflows (`'use workflow'`, `sleep`, approval hooks, `auto-delete`) for claims/approvals/settlements; batched Cron/Queues for outbox + ingest. Portable via Postgres World. **Lane-duplicated (ADR-2):** two completely distinct workflow runtime instances — dev-lane workflows/queues/crons never share state with prod, each reading its own lane env |
| **Bootstrap scraping & Evals sandbox** | Batched HTTP Cron/Function (`impit`) + **Vercel Sandbox** (bursty Patchright & CI agent evals) | Tier-1 index diffs every 10–15 min (~$0.10/mo); Sandbox Active CPU pricing for bursty browser runs & isolated evals; decoupled behind `supply.ingest` so scraping fades out as exclusive supply grows (ADR-5) |
| **Judge** | Vercel AI SDK (`generateObject` + Zod) via AI Gateway | 0% token markup; deterministic pre-filter → typed intrinsic-value battery on small model → vision/frontier escalation on promise |
| **Metering & billing** | Atomic Postgres ledger + Stripe (behind `MeterPort`) | `SELECT ... FOR UPDATE` on `budget_pools`/`charges`; `Principal` splits `apiSpendCapCents` vs. `commerceSpendCapCents` for future paid goods/escrow (ADR-4) |
| **Object store** | Cloudflare R2 (S3-compatible) | Photos, raw scrape payloads, full trajectory transcripts — **$0 egress** (kept over Vercel Blob; ADR-3) |
| **Auth** | Better Auth (humans + OAuth 2.1 provider for MCP hosts) + scoped API keys (headless bots) | Resolves to one delegated `Principal` in `packages/contracts` |
| **Email & Push** | Resend (transactional email) + Expo Push (FCM/APNs) | Keeper alerts, approval prompts, giveaway receipts, giver reply notifications |
| **Analytics & Tracing** | PostHog (API-queryable) + OpenTelemetry structured logs | Funnel metrics + end-to-end `traceId` across API, outbox, Queues/Workflows, actors, and LLM calls |
| **Verification** | Vitest + Playwright (web) + **EAS Build & EAS Simulators exclusively** (mobile — no local Xcode/simctl/adb dev builds) + Vercel Sandbox (canonical agent suite) | Zero live third-party credentials required for core CI |

### Startup Run-Rate (**~$75–135/mo**)

- Vercel Pro (2 cofounder seats, includes $20/mo usage credit covering launch Functions + Queues + Workflows + bursty Sandbox): ~$40–55
- Neon Postgres (always-on starter, `pdx1`/`iad1`): ~$15–20
- Cloudflare R2 ($0 egress): ~$0–5
- Proxies + LLM judge usage (via AI Gateway): ~$15–40
- Expo EAS plan + remote simulator/build minutes *(all Expo dev builds and simulator verification run exclusively on EAS Cloud — no local Xcode/simctl builds)*: ~$20–30

### Cost & Portability Guardrails (Enforced by Design)

1. **Batch raw ingest — never 1 Workflow per raw scraped listing:** Workflows bill `$0.02/1K` events; reserve them for durable claim/approval/settlement lifecycles (with `auto-delete` on short-lived runs).
2. **Use Sandbox only for bursty jobs:** Sandbox memory bills at `$0.0212/GB-hr` while alive. Keep Tier-1 HTTP scraping in plain Cron/Functions; if browser scraping ever runs 24/7 across many cities, move `apps/actors` to a raw container with zero core rewrite.
3. **Keep core framework-agnostic:** Hono (`Request`/`Response`) + `workflow` SDK (Postgres World) + R2 + Neon mean nothing locks domain logic to Vercel.

### Explicitly Deferred / Not Carried Forward

- **Dropped:** Multi-vendor compute split (Fly.io/Railway + Trigger.dev), persistent mobile SSE + `LISTEN/NOTIFY` server, Vercel Blob for listing media, multi-store soup (SQLite×3 + Blob×4 + SingleStore → one Postgres), self-hosted BullMQ/VPS/SSH boxes, L402/Lightning, Airflow.
- **Deferred off v0 critical path:** Custom `contract-kit` codegen, async CQRS projections, custom client `OrderedReplica` epoch sync, live paid checkout/Stripe Connect payouts (schema is price/quantity-ready with `$0` default in v0), barter `offer` execution & multi-way ring clearing, live WebSocket auction rooms, Hoardr-hosted negotiation proxy LLM, and niche early-stage vendors (Jev, Limitr, Egbe, treg, Hurdle). *(Vercel Board + Vercel Agent are pinned as optional dev-team factory tooling, decoupled from product runtime.)*

---

## 2. Supply Source Tiers (SF Launch — Transitional Bootstrap)

| Tier | Sources | Method & Cadence | v0 Status |
|---|---|---|---|
| **Tier 1 (Public)** | Craigslist free (+materials, curb alerts) · Trash Nothing / Freecycle API · r/SFlist + r/sanfrancisco | Batched HTTP / `impit` index-diff every 10–15 min (fast feeds) or 4×/day (slower feeds) | **v0 launch bootstrap** |
| **First-Party & Agent Supply** | Expo giver photo→draft composer · external Claude/Grok agents posting via MCP | Push-driven direct writes via `supply.createFirstPartyListing` (100% fresh, exclusive) | **v0 launch + long-term core** |
| **Digital lane** | Promoter giveaway campaigns (credits, coupons, compute) · public perk feeds | First-party intake API + multi-unit quantity pools (`05-transactions-billing`) | **v0 Wave 1** |
| **Tier 2 (Walled)** | Facebook Marketplace · Nextdoor · OfferUp · Buy Nothing FB groups | Bursty Patchright in Vercel Sandbox + residential proxies | **Explicit per-source legal/ToS decision — post-v0** |
| **Skip** | Buy Nothing app · Ring Neighbors · closed Discords · IG/X curb accounts | — | Out of scope |

---

## 3. Execution Workstreams

All implementation work is decomposed into **9 non-overlapping sub-plans** across 3 waves (see [`plans/README.md`](./plans/README.md) for ownership globs and anti-conflict rules):

- **Wave 0 (Sequential Gate):** [`00-foundation-spine.md`](./plans/00-foundation-spine.md) — monorepo, boundary-lint, frozen contracts (price/mandate/typed-turn ready), `mcp-handler@2`, port stubs.
- **Wave 1 (7 Parallel Tracks — Zero File Overlap):**
  - [`01-identity-ledger-realtime.md`](./plans/01-identity-ledger-realtime.md) — Auth (Better Auth + OAuth 2.1 MCP + API keys), split-cap `Principal`, ledger, Vercel Queues outbox drainer, Expo Push + webhooks.
  - [`02-supply-actors.md`](./plans/02-supply-actors.md) — Price/quantity-ready supply domain, 3-tier dedupe, freshness/takedown, R2, transitional Tier-1 HTTP scrapers + Vercel Sandbox browser runner.
  - [`03-judge-evals.md`](./plans/03-judge-evals.md) — Spend-ladder intrinsic-value judge, AI SDK port, `policy_versions`, `packages/evals` gate.
  - [`04-demand-matching.md`](./plans/04-demand-matching.md) — Resting-order wants (`max_price_cents`, `mandate_json`, `bundle_id`), PostGIS + pgvector match search, worth explanations.
  - [`05-transactions-billing.md`](./plans/05-transactions-billing.md) — Quantity-aware CAS claims + leases, typed exchange rooms, deep-link bridge + DMs, digital redemptions, Stripe/Postgres metering.
  - [`06-mobile-expo.md`](./plans/06-mobile-expo.md) — Thin Expo app, keeper cards, receipts, claim/approval flows, typed exchange inbox, giver composer.
  - [`07-web-gtm.md`](./plans/07-web-gtm.md) — GTM domain, zero-PII SEO heatmaps, thin Next.js web app + OAuth/MCP onboarding + MCP App card view.
- **Wave 2 (Integration Gate):** [`08-integration-e2e.md`](./plans/08-integration-e2e.md) — unified Drizzle migration, master Vercel Workflows sagas, canonical 8-task agent suite (including two-sided & prompt-injection tests in Vercel Sandbox), full CI sign-off.

---

## 4. Loop Discipline & CI Verification Contract

- **Verification sets ship speed.** Every sub-plan ships runnable proof artifacts, not verbal claims.
- **Nothing self-edits live.** Poll cadences, strictness, match weights, and judge thresholds read from `policy_versions` and promote only via held-out eval gates with `why_memory` records.
- **Official stack skills installed before scaffolding.** Wave 0 (`plans/00-foundation-spine.md`) installs verified first-party skills (`expo/skills`, `vercel-labs/agent-skills`, `vercel-labs/openreview`, `vercel/turborepo`, `vercel/vercel`, `vercel/workflow`, `vercel/vercel-plugin`, `vercel/ai`, `vercel/sandbox`, `neondatabase/agent-skills`, `better-auth/skills`, `stripe/ai`, `yusukebe/hono-skill`, `resend/resend-skills`, `posthog`) into `skills-lock.json` before any code is scaffolded, plus the audited community skill `OthmanAdi/openui-forge` for OpenUI generative UI (plans 06/07 — no official OpenUI skill exists upstream; client-side Lang + renderer only, inference stays on Vercel AI Gateway per ADR-1). Repo-specific operational skills are added incrementally in Wave 2.

Every PR runs the same deterministic verification loop with **zero production credentials** — unit-level proofs stay fully offline; database contract tests run against ephemeral dev-lane Neon branches per ADR-2 (dev lane credentials only, never prod). Lane selection is always explicit (`:dev`/`:prod` scripts); ambiguous commands refuse to run:

| Command | Proves |
|---|---|
| `pnpm check:types` | TypeScript compilation across all packages and apps |
| `pnpm check:boundaries` | Package DAG, zero cross-domain imports, zero direct vendor imports in domains |
| `pnpm test:unit` | Domain state machines, quantity CAS concurrency, leases, pre-filters, worth math, capability isolation |
| `pnpm test:contract` | Replayed feed fixtures, REST/MCP parity, OAuth/API-key sender gates, idempotency (`409`), typed exchange turns against the dev-lane database (ephemeral Neon branch per CI run) |
| `pnpm eval:regression` | Golden regression fixtures + deterministic/rubric trajectory checks |
| `pnpm verify:web` / `pnpm verify:mobile` | Playwright screenshots for `apps/web` PRs; simulator capture for `apps/mobile` PRs |
