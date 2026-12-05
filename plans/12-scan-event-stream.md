# Plan 12 — Scan Event Stream: making the pipeline observable truth

**Status:** draft — 2026-12-06, written interactively with the founder. Not yet started. **Sequencing (founder, 2026-12-06): plan 13 (judge machinery) executes FIRST — truth machinery before the presentation of truth. This plan follows; its consumers are all downstream.**
**Ownership:** `packages/db/src/schema/**` (scan-events table addition), `packages/core/src/domains/{supply,judge}/**` (instrumentation), `apps/api/src/routes/supply.ts` + `apps/api/src/routes/scan.ts` (new), `packages/contracts/src/domains/**` (scan feed types — the explicitly declared contract-opening scope), `scripts/lane/` additions. **Zero overlap with plan 11** (no `apps/mobile/**` files) and zero overlap with plan 09 (no scan-theater UI — this plan delivers the stream plan 09 consumes).
**Read-only references:** `plans/09-scan-sift-scene.md` (the consumer), `ARCHITECTURE.md` §7 (single-writer state ownership), `docs/WORKFLOWS.md`, `plans/archive/10-agent-harness-wave.md` (outbox/event precedent).

---

## 1. Why this plan exists

Plan 09 (the sift theater) is explicitly gated: *"gated on the scan pipeline emitting real events"* and *"no fabricated throughput — scene is demonstrably driven by the event stream"*. Today that gate cannot open, for reasons that are structural, not cosmetic. This plan builds the stream. The same stream later feeds push-notification triggers (the verdict moment is the alert moment) and judge observability (plan 13 consumes it for drift signals) — three downstream consumers, one substrate.

## 2. Current-state inventory (verified 2026-12-06 against the tree)

**What exists:**

- **A transactional outbox substrate.** Every domain command flows through `executeIdempotentWithOutbox` (`apps/api/src/realtime/composition.ts:118`) — typed events (`supply.external_listings_ingested`, `judge.listing_judged`, `supply.stale_sweep_completed`, ~20 types) land in `outbox_events` **in the same transaction** as the state change. Consistency is already solved; observability is not.
- **Rich verdict evidence.** `verdicts` + `judge_receipts` carry typed answers, deterministic checks, veto reasons, confidence, cost, worth explanations — everything a theater needs *about the outcome*.
- **Aggregate stats.** `scanStats` (`apps/api/src/realtime/agent-reads.ts`) already computes ingested/keeper/reject counts for the agent surface — proof the read-model pattern works.

**Why none of it is a scan stream — the four gaps:**

1. **The pipeline is monolithic by construction.** Ingestion is one command (`supply.ingestExternalListings`, `apps/api/src/routes/supply.ts:250`): inside a single transaction it ingests listings, attaches photos, judges each one inline (`tx.judge.judgeListing`), sets statuses, and matches against wants. Nothing inside that transaction is observable until commit, and at commit the *only* event emitted is the coarse `supply.external_listings_ingested` batch receipt (counts + listing IDs). The judge stage — the entire subject of the theater — emits **nothing at all** on the ingest path. (`judge.listing_judged` exists only on the manual re-judge endpoint, which production traffic never uses.)
2. **Outbox payloads are operational receipts, not render models.** They carry IDs and counts for webhook delivery — no title, no photo/thumbhash, no category, no neighborhood, no verdict detail. A theater consuming them would need a second fetch per event, which means the stream isn't the stream.
3. **The outbox is a delivery substrate, not a journal.** Its semantics are PENDING/PUBLISHED/DEAD_LETTER with retry — it exists to push webhooks/notifications outward. It has no cursor, no ordering guarantee consumable by clients, no retention policy for replay, and overloading it with observability traffic corrupts its delivery purpose.
4. **There is no consumer surface of any kind.** No endpoint, no cursor, no feed. A client cannot observe the pipeline even coarse-grained — full stop. This is the literal gate on plan 09.

## 3. Target architecture

**One sentence:** an append-only `scan_events` journal, written in-transaction at every pipeline stage, carrying render-ready payloads, consumed through a cursor-based feed endpoint.

```
Craigslist poll / first-party post / revalidation sweep
        │  (each existing command, unchanged in behavior)
        ▼
┌─ inside the SAME transactions as today ─────────────┐
│  ingest listing      → scan.listing_entered          │
│  dedupe outcome      → fold into entered payload     │
│  judge tier-0 veto   → scan.tier0_vetoed (instant)   │
│  judge tier-1 result → scan.tier1_completed          │
│  decision layer      → scan.verdict_issued           │
│  status transitions  → scan.listing_exited (stale/   │
│                        gone/rejected/expired)        │
└──────────────────────────────────────────────────────┘
        │  rows in scan_events (monotonic seq)
        ▼
GET /v1/scan/events?after=<seq>&limit=<n>     ← cursor poll, v1
        │
        ├── plan 09 sift theater (future, mobile — NOT this plan)
        ├── future push trigger point (verdict_issued = alert moment)
        └── plan 13 drift signals (verdict distribution over time)
```

**Three design decisions, argued:**

**D1. A dedicated journal table, not the outbox.** The outbox's job is guaranteed outward delivery with retry; the journal's job is ordered observability with retention. They differ in retention (journal needs windowed replay), in payload (journal is render-rich), and in consumption (cursor vs worker). `outcome_events` in the ledger domain is the precedent: a domain-owned append-only event table coexisting with the outbox, each honest about its purpose. Writing scan events in the same transactions as the pipeline mutations preserves the exact consistency guarantee the outbox pattern already proves: an event can never claim work that didn't commit.

**D2. Cursor polling v1, SSE as a documented upgrade — and explicitly no RTDB.** The realtime question was considered directly (founder, 2026-12-06): RTDB-class systems (Firebase-style sync) solve bidirectional sync of mutable shared state with conflict resolution — none of which exists here. The scan stream is append-only, one-way, server-authoritative, low-frequency; the only real requirement is low-latency *discovery* of new events. Scan volume is bursty at cron cadence (minutes), so a cursor poll at 2–5s is theater-realtime for v1 and trivially cacheable/debuggable. The journal is deliberately **transport-agnostic**: cursor semantics are the correctness layer, transport is a detail. When plan 09's theater exists and sub-second latency visibly matters, SSE (the same transport wave-3 chat already uses) is a ~50-line endpoint addition on the *same* cursor — not a re-architecture. Vercel function duration limits mean SSE connections cycle regardless, which is precisely why the cursor design is the asset and the socket is not: a reconnecting client resumes mid-stream trivially. Websockets are rejected for one-way data — no benefit over SSE, real complexity cost.

**D3. In-transaction stage emission, not pipeline decomposition.** The tempting big design is breaking the monolithic ingest command into queued stages (ingest → queue → judge → queue → match). **Rejected for v1**: it re-architects a working pipeline for observability's sake, introduces queue latency into match timing, and touches the idempotency/retry semantics that are already proven. Instead: emit stage events *inside* the existing transaction. The cost — events within one batch share a commit timestamp — is solved by the monotonic sequence column, which preserves exact ordering regardless of timestamp ties. The decomposition may become necessary for scale later; the journal does not preclude it (events would just be written from more transactions instead of fewer).

## 4. Schema — the `scan_events` table

```sql
scan_events
  seq           bigserial PRIMARY KEY        -- the cursor; exact ordering
  id            text NOT NULL UNIQUE         -- deterministic event id (idempotent replay safety)
  event_type    text NOT NULL                -- scan.listing_entered | scan.tier0_vetoed |
                                             -- scan.tier1_completed | scan.verdict_issued |
                                             -- scan.listing_exited
  listing_id    text NOT NULL                -- FK listings.id, cascade
  batch_id      text NOT NULL                -- ingest command trace id — correlates one batch's stages
  payload       jsonb NOT NULL               -- render model per event type (§5)
  occurred_at   timestamptz NOT NULL         -- logical stage time inside the transaction
  created_at    timestamptz NOT NULL DEFAULT now()
  indexes: (seq) [pk], (listing_id, seq), (event_type, seq), (batch_id)
```

- **`seq` is the sole cursor** — bigserial assigns at insert order inside the transaction, so stage order is exact even when timestamps tie.
- **`batch_id`** is the ingest command's existing trace id — this is what makes plan 09's "log correlation" verification possible: one batch, all its stages, one correlation key.
- **Retention:** a sweep (rides the existing cron infrastructure) deletes rows older than 14 days. Aggregates never die because `scanStats` computes from `listings`/`verdicts`, not from the journal. 14 days is generous theater replay window at current volume (hundreds of rows/day).

## 5. Event payloads — render-ready, no second fetch

The theater test: **a client must be able to render every event without any additional query.** Every payload therefore carries the listing's render identity, duplicated per event — deliberate denormalization, because the journal is a read model and immutability beats normalization here (a listing edited later must not rewrite theater history).

**Shared envelope in every payload:** `title`, `category`, `neighborhood`, `thumbhash` (nullable — external photos may still be processing), `dominantHex`, `imageVariantKey` (signed-key reference for the card sprite), `sourceKind`.

Per event type:

- `scan.listing_entered`: + `externalKey`, `dedupeOutcome: "new" | "exact_dupe" | "near_dupe_clustered"`, `clusterId`, `freshUntil`
- `scan.tier0_vetoed`: + `vetoReasons[]` (the deterministic pattern hits — scam/hazard/junk), `checkResults[]` (key/passed/detail — the battery-of-checks HUD data, verbatim from the receipt)
- `scan.tier1_completed`: + `evidenceScore`, `conditionGrade`, `modelConfidence`, `modelCostMicros`, `modelDurationMs`, `injectionAttempt` (boolean — security theater moment), `degraded: boolean` (true when Tier-1 was unreachable and deterministic-only ran)
- `scan.verdict_issued`: + `verdict` (keeper/reject/needs_review), `confidence`, `worthExplanation`, `fairValueLowCents/HighCents`, `policyVersionId`
- `scan.listing_exited`: + `exitReason: "stale" | "gone" | "expired" | "rejected"`, `finalVerdict` when known

**PII discipline:** payloads pass through the same `redactListingForPublic` treatment the public read path already uses — the journal is potentially client-facing, so it inherits public-read redaction rules at write time. Never store raw descriptions (PII carriers); the theater renders title + photo + verdict, not body text.

## 6. Instrumentation — where events are written

All inside `apps/api/src/routes/supply.ts` + `packages/core/src/domains/{supply,judge}` — precisely:

1. **Ingest command** (`supply.ts` `ingestExternalListings` execute block): after dedupe, one `scan.listing_entered` per listing. After each inline `judgeListing`, the stage events — **but the stage detail lives inside the judge service**, so the judge service gains an optional event sink (see below).
2. **Judge service** (`judge/service.ts`): `judgeListing` emits `scan.tier0_vetoed` when a deterministic veto short-circuits, `scan.tier1_completed` after the model battery (or degraded fallback), `scan.verdict_issued` at decision. Implementation shape: an injected `ScanEventSink` port with a no-op default — the service stays pure-domain; the SQL-backed sink is composed in the API layer. This respects the existing port/repository pattern exactly.
3. **First-party posting path** (`supply.ts` POST listing + `upload-photo`): same events — first-party listings are judged too (`supply.ts:285`), and the theater must not silently omit them.
4. **Sweeps** (`supply.stale_sweep`, `revalidation_sweep`): `scan.listing_exited` per transitioned listing. Batch-capped — sweeps can touch hundreds; the journal writes one row per listing but sweep events are inserted in a single multi-row INSERT per batch.
5. **The manual re-judge endpoint** (`judge.ts`): emits the same stage events (it is how fixture replays and shadow-eval comparisons will appear in the journal).

**Idempotency honesty:** commands can replay (idempotency keys dedupe the *command*, but a retried ingest command that finds existing listings skips re-judging — verified: `findVerdict` short-circuits). Events are written only for work actually performed in this transaction, never for replayed no-ops — the journal records real work, not attempted work. Deterministic event ids (`scan_evt_<listingId>_<stage>_<policyVersionId>`) make even a buggy double-write collapse on the UNIQUE constraint rather than duplicating theater history.

## 7. The feed endpoint

`GET /v1/scan/events?after=<seq>&limit=<n>` in a new `apps/api/src/routes/scan.ts`:

- **Auth:** authed session required in v1 (the theater is an `(authed)` surface per plan 09/11). A public-marketing variant is a possible fast-follow but is *not* in this plan — the marketing counter today is static copy and upgrading it is a separate decision.
- **Response:** `{ events: ScanEvent[], nextCursor: number, lagMs: number }` — `lagMs` (now minus newest returned seq's created_at) is the honesty signal: the theater displays "live" only when lag is small, and falls back to idle/quiet state when the pipeline is quiet. This is plan 09's honest-state requirement served by design, not by client guessing.
- **Contract types** in `packages/contracts/src/domains/scan.ts` — `ScanEvent`, `ScanEventType`, per-type payload schemas (zod). **This is the declared contract-opening scope of this plan** — one focused contract addition, not a contract refactor.
- **Rate discipline:** limit capped at 200; empty polls return quickly with `nextCursor` unchanged. No long-polling in v1.

## 8. The replay fixture — plan 09's verification dependency

Plan 09 accepts *"a recorded fixture replay"* as proof of real-driven theater. This plan delivers the recording instrument: `scripts/lane/scan-replay` — captures one real ingest batch's journal rows (by `batch_id`) into a JSON fixture committed under `packages/evals/fixtures/scan-replays/`, plus a dev-lane replayer that re-inserts the fixture rows into `scan_events` with fresh seqs on demand. The theater team can then develop against a deterministic, real-shaped, real-content event sequence without waiting for cron luck. (Replayer is dev-lane-only via the script-lane guard — never prod-capable, not that prod exists.)

## 9. Execution order

1. **Contract + schema** — `scan.ts` contract types, `scan_events` table, `pnpm db:push:dev`. Verification: types compile, table exists in dev Neon.
2. **Sink port + judge instrumentation** — `ScanEventSink` port, SQL implementation, judge stage emission, no-op default preserving purity. Verification: unit tests — fixture judge run emits exactly the expected event sequence per branch (veto/tier1/degraded).
3. **Ingest + first-party + sweeps instrumentation** — the remaining write sites. Verification: live ephemeral-Neon contract test — run a real ingest command, assert the full stage sequence per listing in journal order with correct batch correlation.
4. **Feed endpoint** — cursor semantics, auth, lag computation. Verification: contract test — insert known events, paginate through cursor boundaries, verify ordering/cursor monotonicity/limit behavior; auth negative tests.
5. **Replay instrument** — capture script + dev replayer. Verification: capture a real dev ingest, replay it, diff event content modulo seq/timestamps.
6. **Live dev proof** — trigger a real Craigslist ingest poll in dev, read the feed end-to-end, record the JSON as the plan's verification artifact. This JSON is what gets handed to whoever builds plan 09.

## 10. Verification gate

- `pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit` green.
- Live contract test: one ingest batch produces the complete ordered stage sequence (entered → [tier0_vetoed | tier1_completed] → verdict_issued) per listing, sharing one `batch_id`.
- Feed proof: cursor pagination across a batch boundary loses zero events and duplicates zero events (the two cursor-pathology classes).
- PII proof: no raw description text anywhere in journal payloads (grep-level test over captured rows).
- Deploy + live dev proof per step 6; revision-verified per lane rules.

## 11. Explicit non-goals

- **No scan theater UI** — that is plan 09, in `apps/mobile`, for another agent after this lands.
- **No SSE/websocket transport in v1** — cursor polling; SSE is a documented upgrade when the theater exists (§3-D2). No RTDB-class infrastructure ever — wrong problem shape.
- **No pipeline decomposition** into queued stages — instrumentation inside existing transactions, per D3.
- **No backfill of historical events** — the journal starts at deployment. Historical aggregates already exist via scanStats; theater only cares about live flow. (If a demo needs "history," the replay fixture provides it honestly.)
- **No public/marketing exposure** — authed-only v1. The marketing live-counter upgrade is a separate founder decision.
- **No push notification triggers** — the verdict moment is the future send trigger, but wiring sends is the future push plan; this plan only guarantees the event exists with everything a trigger needs.
- **Match/want events** (`demand.*`) stay out of the scan journal — the theater's subject is supply-through-verdict; matching is downstream and already has outbox events if ever needed.

## 12. What this unblocks (the dependency map, stated once)

- **Plan 09** loses its gate: real events, cursor feed, replay fixture, honest-lag semantics — every verification requirement it lists is served here.
- **The future push plan** gets its trigger point: `scan.verdict_issued` with keeper verdict is precisely "a gem was verified" — payload already contains everything a notification needs (title, photo ref, worth explanation).
- **Plan 13** consumes verdict distribution over time from the journal for drift detection instead of scraping verdicts tables with window queries.
