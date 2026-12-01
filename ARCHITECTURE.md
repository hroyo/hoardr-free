# ARCHITECTURE — Dune principles applied to Hoardr

Distilled from the Dune field guide (reverse-engineered `@anysphere/dune`,
Grok Bot 0.63.0) and Lauren Tan's talks. Dune is proprietary — this is the
portable part: an **agent-friendly architecture where the easy path is the
correct path**, enforced by the build, not by docs.

Source: https://sites.tushar.ai/dune-field-guide/
Lauren Tan, *Loops You Can Trust*: https://x.com/poteto/status/2069824386283319343

## The one rule

Agents copy the nearest pattern and take the shortest route that appears to
work. So: make the nearest pattern lead through the correct owner, and make
every shortcut *fail loudly with a diagnostic that names the right move*.

- Bad diagnostic: `Invalid import.` → next attempt is another bypass.
- Good diagnostic: `domains/supply cannot import domains/judge internals.
  Use the judge contract in packages/contracts/judge.` → the fix is the
  message.

Anything you find yourself writing in a comment or doc to warn a contributor
is a candidate for a check. Guidance lives in lint errors and type errors,
encountered exactly at the moment of violation.

## The nouns, mapped

| Dune | Hoardr |
|---|---|
| Feature | A domain package: `identity`, `supply`, `judge`, `demand`, `transactions`, `ledger`, `gtm` |
| Entrypoint | A declared surface on a domain: REST route, MCP tool, signed webhook, push payload, app screen |
| Client | The read model + named commands a consumer gets (mobile app, web, buyer's agent) |
| Host | The single owning domain service behind a contract — owns writes, publishes events |
| Projection | A read-only cross-domain view built from outbox events (e.g. PostGIS + pgvector match index, city SEO heatmap, eval index) |

Three runtime roles to keep strictly separate:

- **Boundary host (`apps/api`)** — composition root for domain services, REST/MCP/webhook adapters, and SSE lanes. Single authority for synchronous commands and reads.
- **Orchestrator (`apps/worker` on Trigger.dev)** — multi-domain sagas (`watch → judge → match → revalidate → alert → contact → redeem`), crons, and durable waits. Calls domain commands; never writes domain tables directly.
- **Executors (`apps/actors` on Agent37 / HTTP)** — disposable scrapers and computer-use workers. Never import domain code or the DB; write raw artifacts to R2 and submit candidates through the `supply` ingest contract.

## One contract, N adapters

Dune's core move: declare the edge once — commands, queries, schemas, domain failure codes, authority bounds, events — then generate adapters. Hoardr has *three* agent surfaces planned (REST, MCP, webhooks) plus two human clients (Expo, Next.js). Hand-maintaining those is exactly the drift agents can't be trusted with.

Note: contract adapters expose **single-domain edges**. Multi-domain orchestration lives in `apps/worker` (Trigger.dev sagas), not in `contract-kit`.

```
packages/contracts/<domain>/   # the only place a domain's API is declared (zero runtime/DB)
  commands:  { name, input, output, failures[], idempotent, authorityBound }
  queries:   { name, input, output, failures[] }
  events:    { name, payload }
packages/contract-kit/         # small Zod-based DSL + generators
  adapters/rest/               # generated Hono routes + OpenAPI 3.1
  adapters/mcp/                # generated MCP tools (with readOnlyHint / idempotentHint)
  adapters/webhooks/           # generated HMAC-signed event payloads
```

Concrete contract shape (keep `contract-kit` small and boring — no giant framework in Phase 0):

```ts
// packages/contracts/transactions/claim.ts
export const claimListing = defineCommand({
  name: "transactions.claimListing",
  idempotent: true,
  authority: { requiredScope: "claims:write", humanApproval: "physical_only" },
  input: z.object({ listingId: ListingId, wantId: WantId.optional(), maxSpendCents: z.number().int().min(0) }),
  output: z.object({
    settlementId: SettlementId,
    legId: ClaimLegId,
    status: z.enum(["accepted", "completed", "failed"]),
    verifiedAt: z.string().datetime(),
  }),
  failures: ["LISTING_GONE", "LISTING_STALE", "ALREADY_CLAIMED", "CAP_EXCEEDED", "TRUST_TIER_REQUIRED"] as const,
});
```

Proof it works: adding `demand.explainMatch` to the contract surfaces it on REST and MCP in the same commit, with identical validation. If a buyer's agent and the mobile app ever see different behavior for the same call, the adapter pattern failed — fix the adapter, not the consumer.

## Commands ≠ reads

Every domain exposes two different interfaces:

- **Read handle** — `get`, `version`, `subscribe`. No mutation methods on it.
- **Named commands** — the legal mutations, e.g. `claimListing`,
  `declareWant`, `revalidateListing`, `settleVoucher`.

This is stronger than REST resource routes: `POST /claims` doesn't tell you
whether it means *requested*, *completed*, or *durably committed*. A named
command does. Don't give all three meanings to the same boolean — a claim
reply carries `{ status: accepted | completed | failed, verifiedAt }`.

## Trust boundary = two gates, five failures

Every entry point (REST, MCP, webhook receiver, Trigger task input) runs:

1. **Sender gate** — resolves any credential (Better Auth session cookie,
   agent API key, LNP voucher, or webhook HMAC) into one `Principal` object
   in `packages/kernel`:
   `{ actorId, actorType: "human" | "agent" | "system", onBehalfOfUserId?, scopes[], spendCapCents?, trustTier }`.
   This models delegated authority ("my agent acts for me") uniformly across
   every surface. Fails → handler never runs.
2. **Schema gate** — args validate against the declared schema. Fails →
   boundary reports the failure.

Then the domain runs, and failures are typed, never raw throws:

| Failure | Meaning | Who owns it |
|---|---|---|
| Untrusted sender | caller lacks scope, delegation, or trust tier for this edge | boundary policy |
| Invalid arguments | schema violation | boundary adapter |
| Domain failure | valid request, domain says no (`LISTING_GONE`, `WANT_EXPIRED`, `CAP_EXCEEDED`, `IDEMPOTENCY_CONFLICT`) | typed code the caller can handle |
| Handler failure | threw outside the declared path | infra diagnostics, generic 500 |
| Transport failure | no usable reply | caller's retry policy — **completion unknown** |

The last row matters most for Hoardr: retrying a `claim` or `redeem` after
an *unknown* completion needs an **idempotency key** or a way to query the
outcome. Every mutating command gets one — claim, redeem, settle, DM send,
placement charge. A `command_receipt` record keyed by
`(caller_scope, command_name, idempotency_key)` stores the input fingerprint,
status, and result: exact retries return the prior result instead of
double-claiming, while reusing a key with a *different* input fingerprint
returns `409 IDEMPOTENCY_CONFLICT`.

## Freshness: generations and ordered replicas

Your availability design (`freshUntil`, verify-on-action, `verifiedAt`) is
the server half. Dune adds the client half:

- **Generation rule** — a read remembers the generation when it starts; a
  write or pushed event advances it. A read that finishes late *cannot
  install* over newer state. Apply to: match snapshots in the app, lane
  counters, inbox state. Any async refresh that lands after a newer event
  must be dropped, not merged.
- **Ordered replica** — every event stream (the SSE lanes, counters, inbox)
  carries `{ streamId, epoch, sequence }`. Client detects a gap → requests
  a snapshot at a cursor → replays successors. Never silently show stale
  state; never fake a tail for a too-old cursor — answer
  "snapshot required," not an empty list that looks like success.
- **Epoch bump** on anything that resets ordering: schema migration,
  account switch, stream re-creation.

## One writer per slice (+ Read Projections)

Each persisted slice has exactly one owning domain package. Other domains get
read handles or projections, never the writer. Enforced in layers, strongest
first:

1. **Workspace packages** — every domain in `packages/domains/*` is its own
   pnpm workspace package. `domains/demand/package.json` literally does not
   depend on `domains/supply`. Writable repositories are never exported.
2. **Schema subpath restriction** — each domain owns `src/schema.ts` and
   exposes it only on a restricted subpath (`./schema`). Only
   `packages/platform/db` is permitted to import `./schema` to assemble
   Drizzle migrations.
3. **Types** — domains share contract DTOs, not mutable DB rows. Domain
   failures are discriminated unions, not strings.
4. **Build/lint** — resolved-import checks (including aliases and barrel
   re-exports) fail CI with repair diagnostics naming the right owner.
5. **Docs** — last, for intent and exceptions only.

**Solving cross-domain queries (CQRS projections).** Single-writer isolation
breaks down if `demand` tries to match listings via N+1 RPC calls to `supply`.
Instead, cross-domain reads live in `packages/projections/`:

- Projections subscribe to domain outbox events and maintain read-only
  denormalized tables / materialized views (e.g. `match_search_index` with
  PostGIS geo + pgvector embeddings, `city_demand_heatmap` for SEO pages,
  `eval_trajectory_index`, `user_hoard_view`).
- Projections **never** write to domain tables; domains **never** write to
  other domains' tables.

## The bans (enforced, not requested)

Dune banned `useEffect` in product code and ~all comments. Hoardr's
equivalents — each must be a failing check, not a sentence in this file:

- **No route/task/tool handler writes the DB directly** — it calls a named
  command. Import check.
- **No domain imports another domain's package or `./schema`** — cross-domain
  reads go through read handles, contract calls, or `packages/projections/`.
- **No domain imports volatile vendors directly** — `Jev`, `Limitr`,
  `Agent37`, `Egbe`, `treg`, `Resend`, `Stripe` live behind ports in
  `packages/platform/*` so vendor churn never leaks into domain logic.
- **No long HTTP calls to compute** — Agent37 work is start/poll; a
  synchronous >Ns await on a sandbox is a type error (executor API doesn't
  expose it).
- **No mutation without an idempotency key** on: claim, redeem, settle,
  contact send, placement charge.
- **No unframed untrusted scrape content** — scraped titles, descriptions,
  and OCR text are wrapped as untrusted data before hitting the judge or MCP
  surfaces (prompt-injection boundary).
- **No "comment says don't"** — recurring review corrections each become
  either a lint rule or an API that can't express the mistake.
- **No second implementation of a contract** — if a surface needs it, it
  comes from `contract-kit`.

## Event publication can't forget

"Saved but crashed before publishing" is the classic stale-client bug.
Every domain command receives a `TxContext` from `packages/kernel` exposing
`tx.emit(event)` so domain state and outbox writes commit atomically:

```sql
BEGIN;
  UPDATE/INSERT domain row ...      -- optimistic CAS: WHERE id = $1 AND version = $2
  INSERT INTO outbox_events (event_id, stream_id, epoch, sequence, payload) ...
COMMIT;
-- outbox drainer (LISTEN/NOTIFY + 5s FOR UPDATE SKIP LOCKED sweep) -> SSE / webhooks / Trigger / projections
```

Consumers must tolerate duplicates — the drainer can crash after delivering.
Receipts, not promises.

## Repo shape (single pnpm monorepo)

```text
hoardr/
├── packages/
│   ├── kernel/                  # Branded IDs, Result/DomainError, Principal/Delegation,
│   │                            #   IdempotencyKey, PolicyRef, Clock, TxContext + OutboxEvent
│   ├── contract-kit/            # Zod contract DSL + REST / MCP / Webhook generators
│   ├── contracts/               # Pure edge declarations (zero runtime/DB):
│   │   ├── identity/            #   commands, queries, events, typed failures per domain
│   │   ├── supply/
│   │   ├── judge/
│   │   ├── demand/
│   │   ├── transactions/
│   │   ├── ledger/
│   │   └── gtm/
│   ├── platform/                # Vendor adapters behind ports (swappable):
│   │   ├── db/                  #   Neon/Drizzle client, schema assembly, migrations, outbox drainer
│   │   ├── storage/             #   BlobPort -> R2 (+ local fs fallback)
│   │   ├── metering/            #   MeterPort -> Postgres atomic ledger (v0) + Limitr adapter
│   │   ├── llm/                 #   JudgeModelPort -> AI SDK + Jev (+ deterministic test double)
│   │   ├── sandbox/             #   ExecutorPort -> Agent37 start/poll
│   │   ├── auth/                #   Better Auth + API key / voucher -> Principal resolver
│   │   ├── realtime/            #   Ordered stream publisher (SSE + Expo Push)
│   │   └── channels/            #   ChannelPort -> Egbe / Resend / external contact bridges
│   ├── domains/                 # 1 workspace package = 1 writer slice (strictly isolated):
│   │   ├── identity/            #   users, agents, delegations, keys, scopes, trust tiers
│   │   ├── supply/              #   sources, raw_captures, listings, dedupe_clusters, freshness
│   │   ├── judge/               #   batteries, policy_versions, verdicts, judge_receipts
│   │   ├── demand/              #   wants (resting orders + offers), taste_profiles, matches
│   │   ├── transactions/        #   settlements, claim_legs, redemptions, contact_threads,
│   │   │                        #   campaigns, placements, charges
│   │   ├── ledger/              #   outbox_events, command_receipts, trajectories, outcomes, why_memory
│   │   └── gtm/                 #   city_zones, waitlists, leads, ad_pools, outreach_runs
│   ├── projections/             # Read-only cross-domain views (match_search_index, SEO heatmaps,
│   │                            #   eval_trajectory_index, user_hoard_view)
│   ├── evals/                   # Rubric graders, golden corpus, hillclimb gate, backchecks, Hurdle
│   ├── client-sdk/              # Typed API client + OrderedReplica store (Expo + Next.js)
│   └── tooling/                 # boundary-lint (with repair diagnostics) + domain codegen
├── apps/
│   ├── api/                     # Composition root: wires contracts -> domains -> REST + MCP + SSE
│   ├── worker/                  # Trigger.dev workflows & multi-domain sagas + crons
│   ├── actors/                  # Disposable scrapers/computer-use (Agent37 Docker / HTTP)
│   ├── mobile/                  # Expo app + widgets (imports client-sdk + contracts only)
│   └── web/                     # Thin Next.js on Vercel (SEO, giver reply links, receipts, docs)
└── .devin/skills/               # Versioned operational & domain skills
```

### Package dependency DAG

```mermaid
flowchart TB
    subgraph APPS["Apps (Deployable Entrypoints)"]
        MOB["apps/mobile<br/>(Expo)"]
        WEB["apps/web<br/>(Next.js)"]
        API["apps/api<br/>(REST · MCP · SSE · Webhooks)"]
        WRK["apps/worker<br/>(Trigger.dev sagas & crons)"]
        ACT["apps/actors<br/>(Agent37 / HTTP scrapers)"]
    end

    subgraph EDGE["Client & Contract Edge"]
        SDK["packages/client-sdk<br/>(typed client + OrderedReplica)"]
        KIT["packages/contract-kit<br/>(REST/MCP/Webhook gen)"]
        CON["packages/contracts/*<br/>(schemas · failures · events)"]
    end

    subgraph CORE["Isolated Domains & Read Views"]
        DOM["packages/domains/*<br/>(1 pkg = 1 writer slice<br/>NO cross-domain imports)"]
        PRJ["packages/projections<br/>(read-only geo/vector/SEO views)"]
        EVL["packages/evals<br/>(graders · corpora · Hurdle)"]
    end

    subgraph INFRA["Platform Ports & Kernel"]
        PLT["packages/platform/*<br/>(db · storage · metering · llm<br/>sandbox · auth · realtime · channels)"]
        KRN["packages/kernel<br/>(IDs · Principal · TxContext · PolicyRef)"]
    end

    MOB --> SDK
    WEB --> SDK
    SDK --> CON

    ACT --> CON
    ACT --> PLT

    API --> KIT
    API --> CON
    API --> DOM
    API --> PRJ
    API --> PLT

    WRK --> CON
    WRK --> DOM
    WRK --> PRJ
    WRK --> PLT

    EVL --> CON
    EVL --> PRJ
    EVL --> PLT

    KIT --> CON
    DOM --> CON
    DOM --> PLT
    DOM --> KRN
    PRJ --> CON
    PRJ --> PLT
    PRJ --> KRN
    PLT --> KRN
    CON --> KRN
```

### Runtime & data-flow topology

```mermaid
flowchart LR
    subgraph CLIENTS["Clients"]
        H["Expo / Web"]
        AG["External Agents<br/>(REST / MCP)"]
    end

    subgraph SYNC["Boundary Host (apps/api)"]
        GATE["Sender + Schema Gates<br/>(Principal resolver)"]
        SVC["Domain Services<br/>(Commands + Reads)"]
        SSE["Ordered SSE Lanes<br/>{streamId, epoch, seq}"]
    end

    subgraph ASYNC["Orchestrator (apps/worker on Trigger.dev)"]
        SAGA["Sagas: watch → judge → match<br/>→ revalidate → alert → redeem"]
        WAIT["Durable Waits<br/>(approvals · replies)"]
    end

    subgraph EXEC["Disposable Compute (apps/actors)"]
        HTTP["impit HTTP actors"]
        A37["Agent37 Sandboxes<br/>(Patchright / CU)"]
    end

    subgraph STATE["Durable State"]
        DB[("Neon Postgres<br/>pgvector + PostGIS<br/>domain tables + outbox + projections")]
        R2[("Cloudflare R2<br/>photos · raw feeds · receipts")]
    end

    H & AG --> GATE --> SVC
    SVC <--> DB
    SVC --> R2
    DB -- "outbox drainer<br/>(LISTEN/NOTIFY + sweep)" --> SSE
    DB -- "outbox events" --> SAGA
    DB -- "outbox events" --> PRJ_NOTE["Projection updaters"]
    PRJ_NOTE -- "refresh read views" --> DB
    SSE --> H & AG
    SAGA <--> WAIT
    SAGA -- "named commands" --> SVC
    SAGA -- "start/poll" --> HTTP & A37
    HTTP & A37 -- "raw payloads" --> R2
    HTTP & A37 -- "ingest contract" --> GATE
```

## Table ownership & core state machines

Every transactional table has one writer domain. Mutations touching contested
state (`listings`, `settlements`, `claim_legs`, budget pools) use optimistic
concurrency (`version` column CAS) or row locking (`SELECT ... FOR UPDATE`).

| Domain (`packages/domains/*`) | Owned write tables | Primary state machine |
|---|---|---|
| `identity` | `users`, `agents`, `delegations`, `api_keys`, `trust_tiers` | Key/delegation: `ACTIVE → REVOKED \| EXPIRED` |
| `supply` | `sources`, `raw_captures`, `listing_clusters`, `listings` | `INGESTED → PREFILTERED_OUT \| JUDGING → ACTIVE \| REJECTED → STALE \| GONE \| CLAIMED \| EXPIRED` |
| `judge` | `policy_versions`, `verdicts`, `judge_receipts` | Policy: `DRAFT → EVALUATING → PROMOTED \| REJECTED \| ROLLED_BACK` |
| `demand` | `wants`, `taste_profiles`, `matches` | Want: `ACTIVE → PAUSED \| FILLED \| WITHDRAWN` · Match: `CANDIDATE → REVALIDATING → ALERTED \| DROPPED_STALE → CLAIM_PENDING \| PASSED \| EXPIRED` |
| `transactions` | `settlements`, `claim_legs`, `redemptions`, `contact_threads`, `contact_messages`, `campaigns`, `budget_pools`, `charges` | Settlement/Leg: `PROPOSED → AWAITING_APPROVAL → RESERVED → CONTACTING → FULFILLED \| RELEASED \| FAILED \| DISPUTED` |
| `ledger` | `outbox_events`, `command_receipts`, `trajectories`, `outcome_events`, `why_memory` | Append-only (outbox transitions `PENDING → PUBLISHED → DEAD_LETTER`) |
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
    ACTIVE --> CLAIMED: CAS version lock on settlement
    ACTIVE --> EXPIRED: max age reached
```

## Security, trust & cost boundaries

- **Prompt-injection boundary:** Scraped listing text, metadata, and OCR text
  are untrusted inputs. Judge prompts wrap scraped fields in explicit
  untrusted-data delimiters and accept only strict typed outputs; MCP
  responses sanitize/frame third-party text before returning it to external
  agents.
- **Anti-Sybil gate for unattended loops:** Digital giveaway redemptions that
  execute without human approval require a minimum `Principal.trustTier` +
  per-account/per-key velocity caps enforced at the `transactions` boundary.
- **PII segregation for Neon eval branches:** Direct PII (phone numbers,
  pickup street addresses, raw giver emails, DM bodies) lives in segregated
  columns/tables and is scrubbed/anonymized by a post-branch hook before a
  cloned Neon branch is exposed to eval runners or agents.
- **Hard cost circuit breakers:** Enforced in `platform/*` and `worker` before
  spending: max ingests/hour/source (catches dedupe regressions), max judge
  $/day, max concurrent Agent37 sandboxes, and max metered residential proxy
  GB/day. Tripping a breaker halts the stage and emits an ops alert.

## Open architectural questions (intentionally unresolved)

These decisions stay open until validated by Phase 0–2 load/cost data — do
not silently hardcode an assumption without closing the question here:

1. **`[OPEN]` `apps/api` hosting & outbox drainer topology:** Persistent
   container (e.g. Fly.io / Railway, API/CLI-managed, no SSH) vs. Vercel
   Fluid Compute. Persistent containers make long-lived SSE lanes, Streamable
   HTTP MCP, Postgres `LISTEN/NOTIFY` outbox draining, and warm Limitr Wasm
   state trivial; Vercel keeps web+API under one vendor but constrains
   long-lived connections and cold-start state.
2. **`[OPEN]` Metering engine in Phase 3 (`MeterPort`):** Start with an
   atomic Postgres ledger (`SELECT ... FOR UPDATE` on `budget_pools` +
   `charges`) behind `MeterPort` until Limitr ships pluggable persistence &
   scoped keys, OR adopt Limitr Cloud ($49/mo) directly?
3. **`[OPEN]` Scraped-supply contact bridge in Phase 3:** For Tier-1 scraped
   listings before first-party posting lands in Phase 4, does v0 use
   (a) verified external deep-link + claim-intent tracking,
   (b) automated Craigslist anonymized-email relay (inbound/outbound SMTP
   parsing via Resend/Cloudflare Email Routing) + TrashNothing API, or
   (c) lightweight first-party giver-reply links earlier?
4. **`[OPEN]` Cross-source dedupe thresholds & canonical ownership:** Exact
   similarity thresholds for perceptual photo hashing (`pHash/dHash`) +
   geohash radius + title embedding clustering across CL/FBM/Nextdoor, and
   whether `GONE` on one source marks the whole `listing_cluster` stale or
   triggers cross-source revalidation first.
5. **`[OPEN]` Neon eval-branch PII scrubbing pipeline:** SQL anonymization
   migration run automatically inside `neon.branch.create` skill vs.
   separate sanitized read replica / synthetic redaction table.

## Build order — one slice before any framework

Don't build the framework first. Build `watch → judge → alert` end to end
and prove each mechanism on it; extract shared machinery only when `match`
needs the same path:

1. **Owner** — ingest service owns `listings`; read handle + `revalidate`
   command; nobody else can write the table. *Proof: a second domain can't
   obtain a setter.*
2. **Discovery** — contract files are discovered; a missing schema or
   duplicate method name fails at build with file+repair. *Proof: adding a
   method requires no registry edit.*
3. **Contract + adapters** — REST and MCP expose `judgeListing` from one
   declaration. *Proof: malformed args never reach the service; an
   out-of-scope key can't call it; a typed `LISTING_GONE` survives the wire.*
4. **Reliable replica** — app keeps lane state through a gap+reconnect via
   snapshot+replay. *Proof: an old read can't overwrite a newer event;
   a gap triggers resync, not guessed state.*
5. **Paved path is shortest** — codegen a new domain skeleton; diagnostics
   name the owner. *Proof: a generated feature passes the same checks;
   importing raw transport fails the build.*
6. **Add primitives as needed** — keyed lifecycles, giveaway campaign
   pools, buyer placements — each new primitive must remove repeated product
   logic and name its failure model.

## What NOT to copy

- Electron machinery — surfaces, overlays, preload, WebContents checks.
  Hoardr's process boundary is HTTP/MCP, not IPC.
- Transcript cards — agent-chat UI concern.
- Production-scale everything — the guide's own warning: don't rebuild
  Temporal-grade scheduling to ship a settings page. Trigger.dev already
  *is* your durable orchestrator; Dune's coordinator/daemon layers map to
  it and Agent37, which exist.
- The replica class is not a CRDT — matches and claims are server-decided;
  you don't need multi-writer merge semantics. One authority decides;
  clients are faithful replicas.

## Why this fits Hoardr specifically

- **The judge is already designed this way** — frozen battery, typed
  answers, code decides, receipt. Dune generalizes that: *typed answers in,
  code decides, receipt out* is exactly "named commands + typed domain
  failures + outbox." The moat (auditable verdicts) and the architecture
  (auditable boundaries) are the same idea at two scales.
- **Agent-first means agent-built** — if buyers' agents are the API's
  primary users, your own agents are the codebase's primary authors. A
  repository where the wrong move fails the build is what lets an agent
  with minimal context ship a correct feature.
- **Receipts as protocol** — Dune's `command_receipt`, `attempt_id`,
  `verifiedAt`-style fields are the same shape as your verdict receipts.
  The ledger mentality applies to infrastructure too: every mutation
  carries evidence.
