# ARCHITECTURE — Hoardr System Design & Boundaries

Canonical technical reference for system topology, module boundaries, data ownership, security/compliance guardrails, and Architecture Decision Records (ADRs).
Product requirements live in `PRODUCT.md`; phased execution and v0 stack pins live in `BUILD_PLAN.md`.

---

## 1. Core Architectural Principle

**Make the easy path the correct path, enforced by the build — not by prose.**

Inspired by agent-friendly architecture patterns (including *Loops You Can Trust*): contributors and coding agents copy the nearest pattern and take the shortest path that compiles. Therefore, architectural boundaries are enforced by TypeScript types, lint rules, and contract tests with actionable error messages that name the right fix:

- *Bad:* `Invalid import.`
- *Good:* `domains/supply cannot import domains/judge internals. Call judge via packages/contracts/judge.`

If a review comment has to warn against the same mistake twice, turn it into a lint rule or an API that cannot express the mistake.

---

## 2. Runtime Roles & Data Flow

Keep three runtime roles strictly separate, consolidated onto **one compute platform (Vercel, pinned to `pdx1` or `iad1`)** with Neon Postgres and Cloudflare R2.

**Every role below exists twice — once per lane (ADR-2).** Dev and prod are parallel deployment lanes of the same system: each lane is a complete duplicate deployment (separate Vercel project, Neon project, workflow runtime instance, R2 bucket/namespace, env files, secrets, data). Lane-agnostic code promotes unchanged; data never migrates between lanes. Nothing in the runtime roles may assume a singleton instance — all configuration arrives via the lane env, never hardcoded endpoints:

1. **API & Boundary Host (`apps/api` on Vercel Functions / Fluid Compute)** — Single write authority and composition root. Hosts standard Hono (`Request`/`Response`) REST routes, Streamable HTTP MCP server (`mcp-handler@2` with OAuth 2.1 + MCP Apps), signed webhook emitters, transactional outbox enqueueing, and the first-party agent-chat SSE boundary.
2. **Orchestrator (Vercel Workflows + Queues + Cron)** — Multi-domain durable workflows (`claim → approve → lease → settle → redeem`, GTM city launches, drift backchecks) via the open-source `workflow` SDK (`'use workflow'`, `'use step'`, `sleep`, hooks), plus **batched** Cron/Queue jobs for outbox draining, stale TTL sweeps, and Tier-1 HTTP index polling. Calls `apps/api` internal authenticated commands; **never writes domain tables directly**.
   - **Cost guardrail:** Never spawn 1 Workflow per raw scraped listing — batch raw ingest and pre-filtering in Cron/Queue jobs, and start Workflows only for durable, long-lived state (claims, human approvals, leases, settlements) with `auto-delete` enabled on short-lived runs.
3. **Disposable Bootstrap Executors (`apps/actors` — HTTP Functions + Vercel Sandbox)** — Transitional scrapers completely decoupled from Postgres and `packages/core`. Tier-1 HTTP index diffs (`impit`) run in fast batched Vercel Cron/Function invocations; bursty Tier-2 browser scrapes (Patchright) and isolated canonical agent evals run on demand in **Vercel Sandbox** (Firecracker microVMs, Active CPU pricing). Write raw payloads to R2 and submit normalized candidates exclusively through `apps/api`'s `supply.ingest` command. As exclusive first-party and agent-posted supply grows, `apps/actors` can be throttled or retired with zero core code changes.

**Post-Wave 3 implementation note:** the first production Workflow SDK use is intentionally narrower than the original master-saga picture. Durable agent-chat workflows are bundled as queue-triggered functions inside the `hoardr-api-dev` Vercel project (`apps/api/src/agent-chat` plus the `apps/api/src/workflows` scaffold); the legacy outbox/cron/queue supply pipeline remains unmigrated. `apps/worker` is still the dependency-constrained worker package boundary, but there is currently no separate worker deployment hosting the agent runtime. Treat this as the as-built topology until a future wave deliberately migrates additional orchestration.

```mermaid
flowchart LR
    subgraph CLIENTS["Clients & External Harnesses"]
        MOB["apps/mobile (Expo — product UI: native + web)"]
        WEB["apps/web (Next.js on Vercel)"]
        AG["External Agents (Claude / Grok / ChatGPT / Bots)<br/>REST · Streamable HTTP MCP · MCP Apps"]
    end

    subgraph API["Boundary Host (apps/api — Vercel Functions / Fluid Compute)"]
        GATE["Auth (Better Auth + OAuth 2.1 + API Keys) + Zod Gates (Principal)"]
        SVC["Domain Services + Read Models"]
        OUT["Outbox Enqueue + Vercel Queues Consumer"]
    end

    subgraph WORKER["Orchestrator (Vercel Workflows + Queues + Cron — currently embedded in apps/api deployment)"]
        SAGA["Durable Workflows & Crons"]
        WAIT["Durable Hooks (human approval & claim leases)"]
    end

    subgraph ACTORS["Disposable Executors (apps/actors — Transitional Bootstrap)"]
        HTTP["Batched HTTP / impit index-diff"]
        BRW["Bursty Browser / Patchright (Vercel Sandbox)"]
    end

    subgraph STATE["Durable State"]
        DB[("Neon Postgres (pgvector + PostGIS, pdx1/iad1)<br/>domain tables · read views · outbox")]
        R2[("Cloudflare R2 ($0 egress)<br/>photos · raw scrapes · trajectories")]
    end

    MOB & WEB & AG --> GATE --> SVC
    SVC <--> DB
    SVC --> R2
    DB --> OUT
    OUT -- "Expo Push / signed webhooks" --> MOB & AG
    OUT --> SAGA
    SAGA <--> WAIT
    SAGA -- "internal authenticated commands" --> GATE
    SAGA -- "batched cron / sandbox start" --> HTTP & BRW
    HTTP & BRW -- "raw payloads" --> R2
    HTTP & BRW -- "supply.ingest" --> GATE
```

---

## 3. Simplified Monorepo Shape (Modular Monolith)

Start with **5 workspace packages + 5 apps** instead of dozens of micro-packages. Domain isolation is enforced at the folder boundary via `eslint-plugin-boundaries` and `dependency-cruiser` in CI, giving full modularity with minimal TypeScript/tooling overhead. Split individual domains into separate packages only if independent deployment cadence later justifies it.

```text
hoardr/
├── packages/
│   ├── contracts/               # Zero-runtime-DB Zod schemas, branded IDs, Principal,
│   │                            #   command/query specs, typed exchange turns, DomainError codes, webhooks
│   ├── db/                      # Drizzle client, per-domain schema files, migrations,
│   │                            #   read-only SQL views, transactional outbox + agent conversation tables
│   ├── core/                    # Modular monolith (enforced folder isolation):
│   │   ├── domains/             #   1 folder = 1 writer slice (NO cross-domain imports):
│   │   │   ├── identity/        #     users, agents, delegations, OAuth clients, keys, scopes, trust tiers
│   │   │   ├── supply/          #     sources, raw_captures, listing_clusters, listings (price/qty-ready),
│   │   │   │                    #     listing_drafts (photo→listing pipeline)
│   │   │   ├── judge/           #     policy_versions, verdicts (intrinsic value), judge_receipts,
│   │   │   │                    #     listing_flags (audit-flag review queue)
│   │   │   ├── demand/          #     wants (resting mandates), taste_profiles, matches
│   │   │   ├── feed/            #     user_listing_state (browse sensor: milestones + serving context)
│   │   │   ├── transactions/    #     settlements, claims (leases), redemptions, typed exchange threads,
│   │   │   │                    #     campaigns, budget_pools, metering charges
│   │   │   └── ledger/          #     outbox_events, command_receipts, trajectories, outcomes, why_memory
│   │                            #   (conversation tables are written by apps/api/src/agent-chat directly;
│   │                            #    gtm/ is a planned slice — schema/gtm.ts is an empty placeholder)
│   │   ├── read-models/         #   Read-only cross-domain queries (PostGIS + pgvector match,
│   │   │                        #     SEO city heatmaps, user hoard view) — zero writes
│   │   └── ports/               #   Thin swappable vendor adapters:
│   │                            #     storage (R2), metering (Postgres+Stripe), llm (AI SDK),
│   │                            #     auth (Better Auth + OAuth 2.1), realtime (Expo Push + Webhooks),
│   │                            #     channels (Resend), queue (Vercel Queues)
│   ├── evals/                   # Golden regression/capability fixtures, rubric graders,
│   │                            #   canonical agent-experience test suite (runs in Vercel Sandbox)
│   └── brand/                   # Design tokens (TS + CSS custom properties), vendored font files,
│                                #   mascot asset pipeline. Zero domain logic; the ONLY non-contract
│                                #   package apps/web and apps/mobile may import
├── apps/
│   ├── api/                     # Hono on Vercel Functions: REST + OpenAPI + MCP + agent-chat SSE,
│   │                            #   workflow queue consumer shims, outbox/cron internal endpoints
│   ├── worker/                  # Worker task/package boundary (contracts-only); current Workflow SDK
│   │                            #   agent runtime is embedded in apps/api, not a separate deployment
│   ├── actors/                  # Disposable HTTP (impit) + bursty Patchright (Vercel Sandbox) scrapers
│   ├── mobile/                  # THE product UI (ADR-7): one Expo Router codebase on iOS/Android/web
│   │                            #   + widgets, platform divergence via .web/.native file variants,
│   │                            #   consumes generated typed client only; client-only web export, no server functions
│   └── web/                     # Thin Next.js content/marketing surface only (landing, SEO, receipt links,
│                                #   giver reply links, agent docs) — no product UI, no signin (ADR-7)
└── .devin/skills/               # Versioned operational runbooks (added as integrations land)
```

### Package dependency DAG

```mermaid
flowchart TB
    MOB["apps/mobile"] --> CON["packages/contracts"]
    MOB --> BRAND["packages/brand"]
    WEB["apps/web"] --> CON
    WEB --> BRAND
    ACT["apps/actors"] --> CON
    WRK["apps/worker"] --> CON

    API["apps/api"] --> CON
    API --> CORE["packages/core"]
    API --> DB["packages/db"]

    EVL["packages/evals"] --> CON
    EVL --> CORE
    EVL --> DB

    CORE --> CON
    CORE --> DB
    DB --> CON
```

Notice that **`apps/worker` and `apps/actors` depend only on `packages/contracts`**, not `packages/core` or `packages/db`. Every mutation passes through `apps/api`'s auth, schema, idempotency, and policy gates.

---

## 4. One Schema, Multiple Surfaces (No Custom Framework)

Rather than building a bespoke codegen framework, share **standard Zod contracts** in `packages/contracts`:

- **REST + OpenAPI + Typed Client:** `@hono/zod-openapi` mounts routes directly from `packages/contracts`, emits OpenAPI 3.1, and generates the typed HTTP client consumed by `apps/mobile`, `apps/web`, and `apps/worker`.
- **MCP Surface + MCP Apps:** `mcp-handler@2` (`@modelcontextprotocol/server@2`) exposes Streamable HTTP MCP from the same Zod input/output contracts with `readOnlyHint` / `idempotentHint`, OAuth 2.1 protection (`withMcpAuth` + RFC 9728 Protected Resource Metadata), and **MCP Apps (`ui://` resources via `@modelcontextprotocol/ext-apps`)** so Claude and ChatGPT render interactive keeper receipts and one-tap claim/approve cards inline.
- **Signed Webhooks:** Event payloads are typed Zod schemas in `packages/contracts`, signed with HMAC-SHA256 by the outbox queue consumer for always-on external agents.

Adding a field or command in `packages/contracts` updates REST, OpenAPI, the typed client, and MCP in the same PR.

### Named Commands vs. Read Queries

- **Read queries** (`get`, `list`, `search`) are pure reads with no side effects.
- **Named commands** (`claimListing`, `declareWant`, `revalidateListing`, `redeemVoucher`, `postExchangeTurn`) represent explicit state transitions and return structured statuses (`{ status: "accepted" | "completed" | "failed", verifiedAt }`) — never ambiguous bare booleans.

---

## 5. Trust Boundary, Typed Failures & Idempotency

Every entry point (REST, MCP, webhook receiver, internal worker call) executes two mandatory gates before reaching any domain service:

1. **Sender gate:** Resolves any credential (Better Auth session, OAuth 2.1 MCP access token, scoped agent API key, signed internal worker token, or webhook HMAC) into a unified `Principal`:
   ```ts
   type Principal = {
     actorId: string;
     actorType: "human" | "agent" | "system";
     onBehalfOfUserId?: string;
     scopes: string[]; // e.g. want:write, claim:propose, claim:commit_free, claim:commit_paid
     apiSpendCapCents?: number;       // cap on metered Hoardr API fees
     commerceSpendCapCents?: number;  // cap on marketplace purchase authority (0 in v0 free-only)
     trustTier: number;
   };
   ```
   Splitting `apiSpendCapCents` from `commerceSpendCapCents` prevents platform API query budgets from ever authorizing marketplace purchases when paid secondhand listings and auctions launch.
2. **Schema gate:** Validates inputs against the declared Zod contract.

### Five Failure Classes

| Failure class | Meaning | Handling |
|---|---|---|
| **Untrusted sender** | Missing scope, delegation, or trust tier | `401`/`403` at boundary; handler never runs |
| **Invalid arguments** | Zod schema violation | `400` with structured field errors |
| **Domain failure** | Valid request, domain declines (`LISTING_GONE`, `LISTING_STALE`, `ALREADY_CLAIMED`, `CAP_EXCEEDED`, `TRUST_TIER_REQUIRED`, `IDEMPOTENCY_CONFLICT`, `POLICY_BLOCKED`, `LEASE_EXPIRED`) | Typed discriminated union mapped to 4xx |
| **Handler failure** | Unexpected exception | Logged with `traceId`; generic `500` |
| **Transport failure** | Timeout / network drop — **completion unknown** | Caller retries with same `idempotencyKey` |

### Idempotency Contract

Every mutating command (`claim`, `redeem`, `settle`, `postExchangeTurn`, `charge`) requires an `idempotencyKey`. `command_receipts` keys on `(caller_scope, command_name, idempotency_key)` and stores the request input hash, status, and response:
- Exact retry → returns the stored receipt without re-executing.
- Same key with a different input hash → returns `409 IDEMPOTENCY_CONFLICT`.

---

## 6. Freshness, Realtime, Exchange Coordination & Transactional Outbox

- **Server-side availability:** Every listing carries `lastSeenAt`, `status`, `quantityRemaining`, and `freshUntil`. Matching queries filter on `ACTIVE` + fresh + `quantityRemaining > 0`. Before any alert or claim commits, a point `revalidate` check confirms live availability and stamps `verifiedAt` on the receipt.
- **Client-side freshness (no persistent SSE server in v0):**
  - *Mobile (`apps/mobile`):* Cursor-paginated REST + TanStack Query + **Expo Push** invalidation + foreground/focus refetch (mobile OSes aggressively kill background SSE sockets anyway).
  - *Web (`apps/web`):* TanStack Query + focus refetch.
  - *External Agents:* Always-on bots receive **HMAC-SHA256 signed webhooks**; ephemeral chat agents (Claude, ChatGPT, Grok) pull open turns via MCP (`list_pending_exchanges`) while Expo Push / email alerts the human if a lease is ticking or approval is required.
- **Resting-order exchange coordination (eBay proxy-bid model):**
  - Users and external agents attach typed constraints (`maxPriceCents`, `mandateJson`: pickup windows, condition floor, auto-commit threshold, escalation channel) to standing `wants` / `claims`.
  - Code clears deterministic overlap inside the mandate while external chat sessions sleep — keeping Hoardr **provably neutral on price** when paid goods/auctions arrive.
  - When an exchange requires back-and-forth, the `claim` spins up a **typed exchange room** (`contact_threads` + structured `contact_messages` turns) with a ticking `leaseExpiresAt`. Exact pickup address/contact PII unlocks only after `RESERVED` + human approval, and archives on `FULFILLED | RELEASED`.
- **Transactional outbox (for durable side effects):** Domain state mutations and outbox rows commit atomically in one Postgres transaction using optimistic CAS (`WHERE id = $1 AND version = $2 AND quantity_remaining > 0`) or row locking (`SELECT ... FOR UPDATE`):
  ```sql
  BEGIN;
    UPDATE listings
       SET quantity_remaining = quantity_remaining - 1,
           status = CASE WHEN quantity_remaining - 1 = 0 THEN 'CLAIMED' ELSE status END,
           version = version + 1
     WHERE id = $1 AND version = $2 AND quantity_remaining > 0;
    INSERT INTO outbox_events (id, event_type, trace_id, payload) VALUES (...);
  COMMIT;
  ```
- **Outbox delivery (Vercel Queues + Cron sweep):** After commit, `apps/api` publishes a wake-up message to **Vercel Queues** (`@vercel/queue`) to drain pending `outbox_events` immediately; a lightweight Vercel Cron runs a `FOR UPDATE SKIP LOCKED` sweep for crash recovery. Consumers must be idempotent because at-least-once delivery can replay after a crash.

---

## 7. Data Ownership & Core State Machines

One domain owns writes to each table. Cross-domain reads live in `packages/core/src/read-models/` as read-only SQL views/queries over the same Postgres database — no async CQRS replication lag in v0.

| Domain | Owned write tables | Primary state machine |
|---|---|---|
| `identity` | `users`, `agents`, `delegations`, `oauth_clients`, `api_keys`, `trust_tiers` | `ACTIVE → REVOKED \| EXPIRED` |
| `supply` | `sources`, `raw_captures`, `listing_clusters`, `listings` *(includes `pricing_mode`, `ask_price_cents`, `quantity_total`, `quantity_remaining`, `owner_user_id`, plus the judge-owned catalog write-back columns `canonical_category`, `subcategory`, `attrs`, and `catalog_projection`)*, `listing_drafts` | `INGESTED → PREFILTERED_OUT \| JUDGING → ACTIVE \| REJECTED → STALE \| GONE \| CLAIMED \| EXPIRED` |
| `judge` | `policy_versions` *(config plus immutable golden/shadow evidence in `metrics_json`)*, `verdicts` *(intrinsic `fair_value_low/high_cents`, `condition_grade`, `structured_attributes_json` including catalog extraction)*, `judge_receipts`, `listing_flags` *(audit snapshot + resolution diff)* | Policy: `DRAFT → EVALUATING → PROMOTED \| REJECTED \| ROLLED_BACK` · Flag: `open → resolved \| dismissed` |
| `demand` | `wants` *(includes `max_price_cents`, `mandate_json`, `bundle_id`)*, `taste_profiles`, `matches` | Want: `ACTIVE → PAUSED \| FILLED \| WITHDRAWN` · Match: `CANDIDATE → REVALIDATING → ALERTED \| DROPPED_STALE → CLAIM_PENDING \| PASSED \| EXPIRED` |
| `feed` | `user_listing_state` *(see→open→save→pass→claim milestones + serving context)* | Cumulative milestone flags; `suppressed_at` reserved for junk suppression |
| `conversation` | `agent_threads`, `agent_messages` | User-owned durable chat history; append-only messages with idempotent client-message identity and server attempt ids |
| `transactions` | `settlements`, `claims` *(includes `settlement_id`, `lease_expires_at`)*, `redemptions`, `contact_threads`, `contact_messages` *(typed turns)*, `campaigns`, `budget_pools`, `charges` *(metering kept separate from future commerce escrow)* | Claim: `PROPOSED → AWAITING_APPROVAL → RESERVED → CONTACTING → FULFILLED \| RELEASED \| FAILED \| DISPUTED` |
| `ledger` | `outbox_events`, `command_receipts`, `trajectories`, `outcome_events`, `why_memory` | Append-only (outbox: `PENDING → PUBLISHED → DEAD_LETTER`) |
| `gtm` | *planned, not built* — `schema/gtm.ts` is an empty placeholder; `city_zones`/`waitlist_entries`/`leads`/`outreach_runs` are the spec'd tables | Zone: `SEEDING → THRESHOLD_MET → ACTIVE → PAUSED` (spec) |

```mermaid
stateDiagram-v2
    direction LR
    [*] --> INGESTED: supply.ingest
    INGESTED --> PREFILTERED_OUT: deterministic veto
    INGESTED --> JUDGING: passes pre-filter
    JUDGING --> REJECTED: verdict != keeper
    JUDGING --> ACTIVE: verdict = keeper + receipt
    ACTIVE --> STALE: freshUntil TTL elapsed
    STALE --> ACTIVE: revalidate OK (verifiedAt++)
    ACTIVE --> GONE: revalidate / poll missing
    STALE --> GONE: revalidate missing
    ACTIVE --> CLAIMED: qty_remaining hits 0 (CAS)
    ACTIVE --> EXPIRED: max age reached
```

### Judge/catalog control loop (as-built)

The judge has one **production line** and one **safety spiral** around it. They are deliberately separate so evidence gathering cannot silently change user-visible inventory.

**Production line:**

1. Ingestion judges each listing against the single `PROMOTED` policy row loaded from Postgres. The original version-1 policy is an immutable frozen anchor, not a mutable code constant.
2. Tier-0 is a fixed list of named boolean gates — `prompt_injection`, `is_supply`, `photo_evidence`, `location_known`, `posted_recently` — all reject-consequence, zero model cost. The deterministic tier can only veto; it never parks a listing for review (HOLD exists only post-model: confirmation, flagged concerns, evidence sufficiency, strictness). Everything judgment-shaped goes to the review channel. If the gates pass and budget remains, Tier-1 asks one typed model battery through Vercel AI Gateway. The model supplies evidence and extraction; deterministic code remains the decision authority.
3. Every judgment writes a verdict plus receipt. `keeper` inventory can enter the strict match read model; `reject` inventory is hidden but retained as evidence; `needs_review` remains non-keeper inventory until rescued.
4. When catalog extraction is enabled, typed extraction is projected back onto the listing as `canonical_category`, `subcategory`, sparse `attrs`, and a versioned `catalog_projection` (logistics effort, value density, scarcity, freshness heat, and bundle affinity). This makes inventory queryable without letting extraction bypass the verdict decision.
5. The hourly rescue pass recomputes bounded batches of `needs_review` listings when evidence changes, gateway degradation clears, or limbo ages out. It uses the normal auditable command/outbox path.

**Safety spiral:**

- The immutable golden corpus is replayed offline with fixture-backed model responses, so regression evaluation costs no live model spend.
- A candidate policy is created as `DRAFT`, evaluated against the golden corpus, optionally activated as the single `EVALUATING` shadow candidate, and compared with the incumbent. Shadow judging samples real listings asynchronously, writes only candidate-policy verdict/receipt rows, has no user-visible effects, and yields to production spend.
- Promotion recomputes golden evidence instead of trusting stored summaries, requires the safety gates to pass, and atomically demotes/promotes in one transaction. Rollback is repromotion of stored policy data, never history rewriting.
- The hourly internal regression backcheck replays the promoted policy against the golden corpus, runs rescue before shadow work, and computes world-drift distributions with windowed SQL. Detection writes durable ops evidence and returns failure visibly; it never auto-rolls back. Humans decide.
- Hard cases may be mined into corpus drafts, but drafts require human labeling before ingestion. The system must not label its own homework.

---

## 8. Enforced Guardrails (CI / Lint Checks)

These rules are enforced via `eslint-plugin-boundaries`, `dependency-cruiser`, and contract tests — not comments:

1. **No route/worker/actor writes Postgres directly** — all writes go through domain commands in `apps/api`.
2. **No cross-domain imports** — `domains/A` cannot import `domains/B`; cross-domain reads go through `read-models/` or contracts.
3. **No direct vendor imports inside domains** — LLM, R2, Stripe, Resend, Queue, and auth SDKs live strictly behind `packages/core/src/ports/`.
4. **No long-running HTTP calls to compute** — browser scrapers execute asynchronously in Vercel Sandbox; raw scraping is batched, never 1 Workflow per raw listing.
5. **No mutating command without `idempotencyKey`** on claims, redemptions, charges, and outbound exchange turns.
6. **Zero-SSH operations** — every deploy, migration, log read, and mobile verification step must be executable via API/CLI with no host-local state.

---

## 9. Security, Compliance, Cost & Observability

- **Prompt-injection defense (capability isolation + typed exchange turns):** Delimiters around scraped text and counterparty messages are defense-in-depth, not a security boundary. The real guarantee is **capability separation**: any LLM call that inspects untrusted scraped text, OCR, or counterparty messages has **zero mutating tool privileges** and returns only strict Zod-validated structured outputs. Agent↔agent exchange turns use typed Zod payloads (`proposal`, `counter`, `accept`, `handoff_confirm`), and third-party text is sanitized before reaching external MCP responses.
- **Anti-Sybil gating:** Unattended digital giveaway claims require a minimum `Principal.trustTier` plus per-account and per-key velocity limits enforced atomically in `transactions`.
- **Compliance, ToS & PII boundaries:**
  - Segregate direct PII (emails, phone numbers, street addresses, DM bodies) into dedicated columns/tables.
  - Progressive PII disclosure in exchange rooms: expose only neighborhood and proposed time windows during `PROPOSED`/`CONTACTING`; unlock exact pickup address/contact only after `RESERVED` + human approval.
  - Strip raw scraped PII before publishing programmatic SEO pages, external MCP responses, or Neon eval branches.
  - Provide a public **listing takedown / opt-out** endpoint for scraped content.
  - Require explicit channel consent before automated outbound giver messaging; treat any Tier-2 authenticated scraping as an explicit per-source legal/ToS decision, never default behavior.
- **Hard cost circuit breakers:** Enforced before spending in `ports/` and `apps/worker`: max ingests/hr/source (catches dedupe loops), max judge $/day, max concurrent sandboxes, and max metered proxy GB/day. Tripping a breaker halts the stage and raises an ops alert.
- **Distributed tracing:** Generate/propagate an OpenTelemetry `traceId` across `apps/api` → `outbox_events` → Vercel Queues / `apps/worker` (Workflows) → `apps/actors` → LLM calls, with structured JSON logs queryable via Vercel/provider CLIs.
- **Postgres hygiene & R2 offloading:** Store large raw scrape payloads, listing photos, and full trajectory transcripts in **R2** ($0 egress); keep only compact metadata + R2 object keys in Postgres. Apply TTL retention/archival to `outbox_events` and `trajectories` (and `auto-delete` on short-lived Workflow runs) to prevent storage bloat.
- **Safe migrations:** Use expand-and-contract Drizzle migrations so `apps/api` and `apps/worker` can roll out independently without downtime.

---

## 10. Canonical Decisions (ADRs & Open Questions)

This is the **single source of truth** for architectural decisions across the repo.

### Decided for v0

| ID | Decision | Choice | Rationale |
|---|---|---|---|
| **ADR-1** | Compute & API hosting | **Vercel-consolidated** (`apps/api` Hono + `mcp-handler@2` on Fluid Compute, `apps/worker` on Vercel Workflows + Queues + Cron, bursty `apps/actors` + evals on Vercel Sandbox, `apps/web` on Next.js), pinned to **`pdx1` or `iad1`** | Collapses 4 compute platforms into 1, unlocks OAuth 2.1 MCP + MCP Apps, and cuts ~38% compute cost vs. `sfo1`. Standard Hono `Request`/`Response` + open-source `workflow` SDK (Postgres World) preserve container portability if scale later favors persistent workers. |
| **ADR-2** | Dev/prod database lanes | **Lane architecture, no local harness:** one codebase, one deployment architecture, two isolated infrastructure lanes. Dev lane = separate Neon **dev project** (branch-per-machine, ephemeral branch-per-CI-run); prod lane = Neon **prod project** (`pdx1`/`iad1`, scale-to-zero disabled). No Docker/local container Postgres anywhere — dev IS prod-shaped infrastructure with different credentials. | Lane selection is encoded in scripts (`:dev`/`:prod` explicit, ambiguous commands refuse) — the environment is never ambient. Branch-per-run gives CI isolation without quota burn; identical Postgres/pgvector/PostGIS semantics across lanes because it's the same managed service. Cost: core CI needs dev-lane credentials (never prod) — accepted deliberately, see BUILD_PLAN verification contract. |
| **ADR-3** | Storage & Mobile | **Cloudflare R2** (object store, NOT Vercel Blob) + **Expo** (`apps/mobile`, NOT `v0.app/ios`) | R2 gives $0 egress for listing photos, raw scrapes, and trajectories; Expo provides true native iOS/Android camera, push, widgets, and App Store builds (`v0.app/ios` is a mobile web-app builder, not a native framework). |
| **ADR-4** | v0 metering vs. commerce escrow | **Atomic Postgres ledger** (`SELECT ... FOR UPDATE` on `budget_pools`/`charges`) + **Stripe** behind `MeterPort`; `Principal` splits `apiSpendCapCents` vs. `commerceSpendCapCents` | Cleanly separates platform/ad metering from future peer-to-peer buyer→seller escrow (Stripe Connect manual-capture auth holds) when paid secondhand goods launch. |
| **ADR-5** | Scraped-supply contact & bootstrap cadence | **Verified external deep-link + prefilled message + claim confirmation prompt**; Tier-1 HTTP index-diff every **10–15 min** (batched Cron/Function), slower/browser sources 2–4×/day | Avoids brittle Craigslist SMTP hacks and ToS-violating DM bots. Fast HTTP index polling (~$0.10/mo) prevents SF free gems from going stale before alerting, while keeping `apps/actors` disposable as exclusive first-party/agent listings replace scraping. |
| **ADR-6** | Repo granularity | **4 workspace packages** (modular monolith) with lint-enforced domain folders | Prevents premature build/tooling friction while keeping single-writer boundaries enforceable from day one. |
| **ADR-7** | Product app surface | **One Expo Router codebase is the entire product UI** on iOS, Android, AND web (`expo export --platform web`, hosted on EAS Hosting); platform divergence via `.web.tsx`/`.native.tsx` file variants. **Next.js `apps/web` is scoped to content/marketing only** — landing, SEO, receipt links, agent docs; it never hosts signin or product UI. Expo web export is client-only (`web.output: "single"`): API routes/server functions in `apps/mobile` are forbidden. | Cross-platform sync, state, realtime, and generated-API-client logic are written once in the shared tree instead of reimplemented per platform; React Native Web renders shared components, file variants isolate genuinely native capabilities (camera, push, widgets). Next.js remains the superior SEO/marketing surface but duplicating product UI there would double all product work forever. `apps/api` on Vercel stays the single write authority (ADR-1) — a `"server"` web output would invite a shadow backend in the mobile app, outside boundary enforcement and the lane inventory. |

### Open (validate with Phase 1–2 data)

1. **`[RESOLVED]` Cross-source dedupe thresholds & cluster freshness:** decided 2026-12-07 — Tier-2 dedupe uses the composite scorer (title similarity + pHash/dHash Hamming + geo/neighborhood + time bucket); image-hash matches are exempt from the time bucket because identical photos are non-decaying identity evidence. Cluster freshness is member-level, maintained by propagation: a repost attaching to a cluster re-asserts the item and extends ACTIVE siblings' `fresh_until`; it does NOT mark STALE/GONE members live — post-level liveness stays with the revalidation sweep's own source re-fetch, per-member, never per-cluster.
2. **`[OPEN-2]` Neon eval-branch PII scrubbing pipeline:** Automated SQL anonymization script executed immediately on branch creation vs. exporting a dedicated sanitized snapshot table.
3. **`[OPEN-3]` Post-v0 real-time auction rooms:** Async proxy-bid clearing works natively on Vercel Functions + Workflows; evaluate adding a lightweight WebSocket layer (e.g., Cloudflare Durable Objects) only if live sub-second countdown bidding is added later.
