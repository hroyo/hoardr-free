# ARCHITECTURE — Hoardr System Design & Boundaries

Canonical technical reference for system topology, module boundaries, data ownership, security/compliance guardrails, and Architecture Decision Records (ADRs).
Product requirements live in `PLAN_REBUILD.md`; phased execution and v0 stack pins live in `BUILD_PLAN.md`.

---

## 1. Core Architectural Principle

**Make the easy path the correct path, enforced by the build — not by prose.**

Inspired by agent-friendly architecture patterns (including *Loops You Can Trust*): contributors and coding agents copy the nearest pattern and take the shortest path that compiles. Therefore, architectural boundaries are enforced by TypeScript types, lint rules, and contract tests with actionable error messages that name the right fix:

- *Bad:* `Invalid import.`
- *Good:* `domains/supply cannot import domains/judge internals. Call judge via packages/contracts/judge.`

If a review comment has to warn against the same mistake twice, turn it into a lint rule or an API that cannot express the mistake.

---

## 2. Runtime Roles & Data Flow

Keep three runtime roles strictly separate:

1. **API & Boundary Host (`apps/api`)** — Single write authority and composition root. Hosts domain services, Hono REST routes, MCP server, signed webhook emitters, SSE invalidation stream, and the transactional outbox drainer.
2. **Orchestrator (`apps/worker` on Trigger.dev)** — Multi-domain workflows (`watch → judge → match → revalidate → alert → claim → redeem`), scheduled crons, retries, and durable waits (human approvals). Calls `apps/api` internal authenticated commands; **never writes domain tables directly**.
3. **Disposable Executors (`apps/actors`)** — Stateless HTTP (`impit`) and browser (Patchright) scrapers. Never import domain code or talk to Postgres; write raw payloads to R2 and submit normalized candidates through `apps/api`'s `supply.ingest` command.

```mermaid
flowchart LR
    subgraph CLIENTS["Clients"]
        MOB["apps/mobile (Expo)"]
        WEB["apps/web (Next.js)"]
        AG["External Agents (REST / MCP)"]
    end

    subgraph API["Boundary Host (apps/api — persistent container)"]
        GATE["Auth + Zod Gates (Principal)"]
        SVC["Domain Services + Read Models"]
        SSE["SSE Invalidation Stream"]
        DRN["Outbox Drainer (direct pg LISTEN/NOTIFY + sweep)"]
    end

    subgraph WORKER["Orchestrator (apps/worker — Trigger.dev)"]
        SAGA["Workflows & Crons"]
        WAIT["Durable Waits (human approval)"]
    end

    subgraph ACTORS["Disposable Executors (apps/actors)"]
        HTTP["HTTP / impit scrapers"]
        BRW["Browser / Patchright workers"]
    end

    subgraph STATE["Durable State"]
        DB[("Neon Postgres (pgvector + PostGIS)<br/>domain tables · read views · outbox")]
        R2[("Cloudflare R2<br/>photos · raw scrapes · trajectories")]
    end

    MOB & WEB & AG --> GATE --> SVC
    SVC <--> DB
    SVC --> R2
    DB --> DRN
    DRN --> SSE
    DRN --> SAGA
    SSE --> MOB & WEB & AG
    SAGA <--> WAIT
    SAGA -- "internal authenticated commands" --> GATE
    SAGA -- "start / poll" --> HTTP & BRW
    HTTP & BRW -- "raw payloads" --> R2
    HTTP & BRW -- "supply.ingest" --> GATE
```

---

## 3. Simplified Monorepo Shape (Modular Monolith)

Start with **4 workspace packages + 5 apps** instead of dozens of micro-packages. Domain isolation is enforced at the folder boundary via `eslint-plugin-boundaries` and `dependency-cruiser` in CI, giving full modularity with minimal TypeScript/tooling overhead. Split individual domains into separate packages only if independent deployment cadence later justifies it.

```text
hoardr/
├── packages/
│   ├── contracts/               # Zero-runtime-DB Zod schemas, branded IDs, Principal,
│   │                            #   command/query specs, typed DomainError codes, webhook events
│   ├── db/                      # Drizzle client, per-domain schema files, migrations,
│   │                            #   read-only SQL views, transactional outbox table
│   ├── core/                    # Modular monolith (enforced folder isolation):
│   │   ├── domains/             #   1 folder = 1 writer slice (NO cross-domain imports):
│   │   │   ├── identity/        #     users, agents, delegations, keys, scopes, trust tiers
│   │   │   ├── supply/          #     sources, raw_captures, listing_clusters, listings
│   │   │   ├── judge/           #     policy_versions, verdicts, judge_receipts
│   │   │   ├── demand/          #     wants, taste_profiles, matches
│   │   │   ├── transactions/    #     settlements, claims, redemptions, DMs, campaigns, charges
│   │   │   ├── ledger/          #     outbox_events, command_receipts, trajectories, outcomes
│   │   │   └── gtm/             #     city_zones, waitlists, leads, outreach_runs
│   │   ├── read-models/         #   Read-only cross-domain queries (PostGIS + pgvector match,
│   │   │                        #     SEO city heatmaps, user hoard view) — zero writes
│   │   └── ports/               #   Thin swappable vendor adapters:
│   │                            #     storage (R2), metering (Postgres+Stripe), llm (AI SDK),
│   │                            #     auth (Better Auth), realtime (SSE+Expo Push), channels (Resend)
│   └── evals/                   # Golden regression/capability fixtures, rubric graders,
│                                #   canonical agent-experience test suite
├── apps/
│   ├── api/                     # Persistent Hono server: REST + OpenAPI + MCP + SSE + outbox drainer
│   ├── worker/                  # Trigger.dev workflows, crons, durable waits
│   ├── actors/                  # Disposable HTTP / Patchright scrapers
│   ├── mobile/                  # Expo app + widgets (consumes generated typed client only)
│   └── web/                     # Thin Next.js on Vercel (SEO, receipt links, giver reply links, docs)
└── .devin/skills/               # Versioned operational runbooks (added as integrations land)
```

### Package dependency DAG

```mermaid
flowchart TB
    MOB["apps/mobile"] --> CON["packages/contracts"]
    WEB["apps/web"] --> CON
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
- **MCP Surface:** A thin (~50-line) registry wraps `@modelcontextprotocol/sdk`, registering the same Zod input/output schemas and domain handlers with `readOnlyHint` / `idempotentHint`.
- **Signed Webhooks:** Event payloads are typed Zod schemas in `packages/contracts`, signed with HMAC-SHA256 by the outbox drainer.

Adding a field or command in `packages/contracts` updates REST, OpenAPI, the typed client, and MCP in the same PR.

### Named Commands vs. Read Queries

- **Read queries** (`get`, `list`, `search`) are pure reads with no side effects.
- **Named commands** (`claimListing`, `declareWant`, `revalidateListing`, `redeemVoucher`) represent explicit state transitions and return structured statuses (`{ status: "accepted" | "completed" | "failed", verifiedAt }`) — never ambiguous bare booleans.

---

## 5. Trust Boundary, Typed Failures & Idempotency

Every entry point (REST, MCP, webhook receiver, internal worker call) executes two mandatory gates before reaching any domain service:

1. **Sender gate:** Resolves any credential (Better Auth session, agent API key, signed internal worker token, or webhook HMAC) into a unified `Principal`:
   ```ts
   type Principal = {
     actorId: string;
     actorType: "human" | "agent" | "system";
     onBehalfOfUserId?: string;
     scopes: string[];
     spendCapCents?: number;
     trustTier: number;
   };
   ```
2. **Schema gate:** Validates inputs against the declared Zod contract.

### Five Failure Classes

| Failure class | Meaning | Handling |
|---|---|---|
| **Untrusted sender** | Missing scope, delegation, or trust tier | `401`/`403` at boundary; handler never runs |
| **Invalid arguments** | Zod schema violation | `400` with structured field errors |
| **Domain failure** | Valid request, domain declines (`LISTING_GONE`, `LISTING_STALE`, `ALREADY_CLAIMED`, `CAP_EXCEEDED`, `TRUST_TIER_REQUIRED`, `IDEMPOTENCY_CONFLICT`) | Typed discriminated union mapped to 4xx |
| **Handler failure** | Unexpected exception | Logged with `traceId`; generic `500` |
| **Transport failure** | Timeout / network drop — **completion unknown** | Caller retries with same `idempotencyKey` |

### Idempotency Contract

Every mutating command (`claim`, `redeem`, `settle`, `sendMessage`, `charge`) requires an `idempotencyKey`. `command_receipts` keys on `(caller_scope, command_name, idempotency_key)` and stores the request input hash, status, and response:
- Exact retry → returns the stored receipt without re-executing.
- Same key with a different input hash → returns `409 IDEMPOTENCY_CONFLICT`.

---

## 6. Freshness, Realtime & Transactional Outbox

- **Server-side availability:** Every listing carries `lastSeenAt`, `status`, and `freshUntil`. Matching queries filter on `ACTIVE` + fresh. Before any alert or claim commits, a point `revalidate` check confirms live availability and stamps `verifiedAt` on the receipt.
- **Client-side freshness (keep it simple):** Clients use **cursor-paginated REST + TanStack Query** with lightweight SSE/Expo push invalidation events (`{ topic, resourceId, updatedAt }`). When an event arrives or reconnects, clients invalidate and refetch the affected query key. No custom client-side epoch/sequence replica engine is needed in v0.
- **Transactional outbox (for durable side effects):** Domain state mutations and outbox rows commit atomically in one Postgres transaction using optimistic CAS (`WHERE id = $1 AND version = $2`) or row locking (`SELECT ... FOR UPDATE`):
  ```sql
  BEGIN;
    UPDATE listings SET status = 'CLAIMED', version = version + 1
     WHERE id = $1 AND version = $2;
    INSERT INTO outbox_events (id, event_type, trace_id, payload) VALUES (...);
  COMMIT;
  ```
- **Outbox drainer:** Runs inside `apps/api` over a **direct, non-pooled** Neon connection (`LISTEN/NOTIFY` for low latency + a 5-second `FOR UPDATE SKIP LOCKED` sweep for crash recovery). Consumers must be idempotent because at-least-once delivery can replay after a crash.

---

## 7. Data Ownership & Core State Machines

One domain owns writes to each table. Cross-domain reads live in `packages/core/src/read-models/` as read-only SQL views/queries over the same Postgres database — no async CQRS replication lag in v0.

| Domain | Owned write tables | Primary state machine |
|---|---|---|
| `identity` | `users`, `agents`, `delegations`, `api_keys`, `trust_tiers` | `ACTIVE → REVOKED \| EXPIRED` |
| `supply` | `sources`, `raw_captures`, `listing_clusters`, `listings` | `INGESTED → PREFILTERED_OUT \| JUDGING → ACTIVE \| REJECTED → STALE \| GONE \| CLAIMED \| EXPIRED` |
| `judge` | `policy_versions`, `verdicts`, `judge_receipts` | Policy: `DRAFT → EVALUATING → PROMOTED \| REJECTED \| ROLLED_BACK` |
| `demand` | `wants`, `taste_profiles`, `matches` | Want: `ACTIVE → PAUSED \| FILLED \| WITHDRAWN` · Match: `CANDIDATE → REVALIDATING → ALERTED \| DROPPED_STALE → CLAIM_PENDING \| PASSED \| EXPIRED` |
| `transactions` | `settlements`, `claims`, `redemptions`, `contact_threads`, `contact_messages`, `campaigns`, `budget_pools`, `charges` | Claim: `PROPOSED → AWAITING_APPROVAL → RESERVED → CONTACTING → FULFILLED \| RELEASED \| FAILED \| DISPUTED` *(claims carry `settlement_id` FK for future multi-leg clearing)* |
| `ledger` | `outbox_events`, `command_receipts`, `trajectories`, `outcome_events`, `why_memory` | Append-only (outbox: `PENDING → PUBLISHED → DEAD_LETTER`) |
| `gtm` | `city_zones`, `waitlist_entries`, `leads`, `outreach_runs` | Zone: `SEEDING → THRESHOLD_MET → ACTIVE → PAUSED` |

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
    ACTIVE --> CLAIMED: CAS version lock
    ACTIVE --> EXPIRED: max age reached
```

---

## 8. Enforced Guardrails (CI / Lint Checks)

These rules are enforced via `eslint-plugin-boundaries`, `dependency-cruiser`, and contract tests — not comments:

1. **No route/worker/actor writes Postgres directly** — all writes go through domain commands in `apps/api`.
2. **No cross-domain imports** — `domains/A` cannot import `domains/B`; cross-domain reads go through `read-models/` or contracts.
3. **No direct vendor imports inside domains** — LLM, R2, Stripe, Resend, and auth SDKs live strictly behind `packages/core/src/ports/`.
4. **No long-running HTTP calls to compute** — browser scrapers execute via async start/poll from Trigger.dev.
5. **No mutating command without `idempotencyKey`** on claims, redemptions, charges, and outbound messages.
6. **Zero-SSH operations** — every deploy, migration, log read, and mobile verification step must be executable via API/CLI with no host-local state.

---

## 9. Security, Compliance, Cost & Observability

- **Prompt-injection defense (capability isolation):** Delimiters around scraped text are defense-in-depth, not a security boundary. The real guarantee is **capability separation**: any LLM call that inspects untrusted scraped titles, descriptions, or OCR text has **zero mutating tool privileges** and returns only strict Zod-validated structured outputs. Third-party text is sanitized before reaching external MCP responses.
- **Anti-Sybil gating:** Unattended digital giveaway claims require a minimum `Principal.trustTier` plus per-account and per-key velocity limits enforced atomically in `transactions`.
- **Compliance, ToS & PII boundaries:**
  - Segregate direct PII (emails, phone numbers, street addresses, DM bodies) into dedicated columns/tables.
  - Strip raw scraped PII before publishing programmatic SEO pages, external MCP responses, or Neon eval branches.
  - Provide a public **listing takedown / opt-out** endpoint for scraped content.
  - Require explicit channel consent before automated outbound giver messaging; treat any Tier-2 authenticated scraping as an explicit per-source legal/ToS decision, never default behavior.
- **Hard cost circuit breakers:** Enforced before spending in `ports/` and `apps/worker`: max ingests/hr/source (catches dedupe loops), max judge $/day, max concurrent browser workers, and max metered proxy GB/day. Tripping a breaker halts the stage and raises an ops alert.
- **Distributed tracing:** Generate/propagate an OpenTelemetry `traceId` across `apps/api` → `outbox_events` → `apps/worker` (Trigger.dev) → `apps/actors` → LLM calls, with structured JSON logs queryable via provider APIs/CLIs.
- **Postgres hygiene & R2 offloading:** Store large raw scrape payloads, listing photos, and full trajectory transcripts in **R2**; keep only compact metadata + R2 object keys in Postgres. Apply TTL retention/archival to `outbox_events` and `trajectories` to prevent table/vacuum bloat.
- **Safe migrations:** Use expand-and-contract Drizzle migrations so `apps/api` and `apps/worker` can roll out independently without downtime.

---

## 10. Canonical Decisions (ADRs & Open Questions)

This is the **single source of truth** for architectural decisions across the repo.

### Decided for v0

| ID | Decision | Choice | Rationale |
|---|---|---|---|
| **ADR-1** | `apps/api` hosting | **Persistent container** (Fly.io or Railway, API/CLI-managed, zero SSH); `apps/web` on Vercel | Makes long-lived SSE, Streamable HTTP MCP, and direct-connection Postgres `LISTEN/NOTIFY` outbox draining simple and reliable. |
| **ADR-2** | Local & CI database | **Docker Compose Postgres** (`pgvector` + `postgis`) locally & in CI; **Neon** in staging/prod | Zero-latency offline deterministic tests without burning branch quotas; Neon still gives prod-clone eval branches and read replicas. |
| **ADR-3** | v0 metering backend | **Atomic Postgres ledger** (`SELECT ... FOR UPDATE` on `budget_pools`/`charges`) + **Stripe** behind `MeterPort` | Removes external metering dependencies and upstream feature blockers from Phase 3. Swappable to Limitr/edge metering later if latency demands it. |
| **ADR-4** | Scraped-supply contact v0 | **Verified external deep-link + prefilled message + claim confirmation prompt** | Avoids brittle Craigslist SMTP relay hacks and ToS-violating third-party DM automation; native Hoardr DMs ship with first-party posting and digital giveaways. |
| **ADR-5** | Repo granularity | **4 workspace packages** (modular monolith) with lint-enforced domain folders | Prevents premature build/tooling friction while keeping single-writer boundaries enforceable from day one. |

### Open (validate with Phase 1–2 data)

1. **`[OPEN-1]` Cross-source dedupe thresholds & cluster freshness:** Exact thresholds for perceptual photo hash (`pHash/dHash`) + geohash radius + title embedding similarity across sources, and whether `GONE` on one source marks the entire `listing_cluster` stale or triggers cross-source revalidation first.
2. **`[OPEN-2]` Neon eval-branch PII scrubbing pipeline:** Automated SQL anonymization script executed immediately on branch creation vs. exporting a dedicated sanitized snapshot table.
