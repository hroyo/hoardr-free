# Plan 18 — Taste profile & match engine: from want-scoring to person-scoring

**Status:** DRAFT — design document; not approved for implementation.
**Single source of truth:** this file specifies the demand-side half of the product loop — a persisted account-scoped taste profile, the catalog-facet-aware match scorer, the outcome feedback loop, and the evaluation corpus that must exist before any of it ships. Where silent: `ARCHITECTURE.md`, `plans/13-judge-catalog-machinery.md` (verdict/catalog artifacts this plan consumes), `plans/15-hoardr-listing-document.md` (the document the facets come from), `plans/16-judge-confidence-honesty.md` (calibration doctrine — report first, gate later), `TODO_TASTE_PROFILE_MATCHING.md` (the audit this plan resolves) govern.
**Ownership:** `packages/core/src/domains/demand/**` (scorer, worth assessment, embedding composition), `packages/core/src/read-models/match-search.ts` (candidate projection), `packages/db/src/schema/demand.ts` (want effort fields, `taste_profiles` table), `apps/api/src/routes/demand.ts` (profile read, signal ingest, outcome endpoints), `apps/mobile/src/lib/taste-signals.*` (flush-on-conversion), `packages/evals/src/match-*.ts` (new eval corpus + harness). **Coordination:** `packages/contracts/**` additive fields only (taste profile + want effort are new shapes, never edits to frozen types); `apps/api/src/routes/supply.ts` is read-only here — the match call site stays as-is. The mobile-side signal capture is already landed on `feature/judge-catalog-m1`; this plan owns its server flush, not the capture surface (plan 11 territory).
**Read-only references:** `TODO_TASTE_PROFILE_MATCHING.md` §1–2 (the audited gap map — this plan is its resolution); the pile taste-signal pin at `plans/11-mobile-native-app.md` §9; match outcome semantics in `domains/demand/service.ts` (`ALLOWED_MATCH_TRANSITIONS`).

---

## 1. The thesis

Today's scorer answers *"does this listing fit this want?"* — keyword overlap, embedding cosine, geo, worth, threshold. It is correct but **amnesiac**: it knows nothing about the person holding the want, and it never reads the richest data the pipeline produces — the judge's own `catalog_projection` sits on every listing row, unconsumed.

The thesis: **the match engine's unit is the person, not the want.** A want is one explicit slice of a taste profile that also accumulates implicit signal — what they dug out of the pile before they had an account, which alerts they claimed vs passed, which categories recur. And the listing side is *already* a structured document: `itemType`, `sizeClass`, `stairs`, `carryCrew`, `conditionGrade`, `scarcityClass`, `freshnessHeat`, `logisticsEffortScore`. Scoring person↔listing means binding the profile's affinities and tolerances to the catalog's facets — not just string-matching queries.

**Two doctrines, borrowed from the judge side:**

1. **Rank, don't gate.** Taste changes ordering, never visibility. A profile that hides listings is a filter bubble with extra steps; the want stays the hard gate (explicit user intent), the profile only reorders within what the want admits. Same asymmetry as the judge: machinery proposes, policy disposes.
2. **Evals before features.** The judge has a golden corpus because verdicts are measured. The matcher currently has *no* labeled data — any scorer change shipped now is unfalsifiable. The labeled want↔listing corpus lands first, the facet scorer second, the profile bias last. This ordering is non-negotiable and follows plan 16's "report first, gate later" doctrine.

## 2. The audited gap (from TODO_TASTE_PROFILE_MATCHING.md §2)

| piece | state today | this plan |
|---|---|---|
| Taste signals | device-local pile log → want-seed chips → **cleared** | flush to a server profile at conversion; keep accumulating after |
| Want shape | `query`, `category`, strictness, geo, price caps | + effort tolerance fields (carry alone, truck, stairs ok) — gives `stairs`/`carryCrew`/`sizeClass` something to bind to |
| Scorer inputs | title/desc/category/neighborhood + embedding cosine | + `catalog_projection` facets: itemType alignment, condition floor, effort fit, scarcity/freshness urgency |
| Listing embedding text | title + desc + category + neighborhood | + catalog terms (itemType, brand, eraStyle, material) — thin CL posts embed poorly today |
| Outcome labels | match statuses exist; nothing consumes them | `PASSED`/`CLAIM_PENDING`/`EXPIRED` transitions write profile affinities — the label source that builds itself |
| Eval corpus | none | labeled want↔listing pairs, facet-ablation harness, north-star alert→claim metric |

## 3. The taste profile entity

`packages/db/src/schema/demand.ts` — the `taste_profiles` table **already exists** (line 62): `user_id` PK, `category_weights_json`, `strictness_policy_id` → `policy_versions`, `updated_at`. This plan **extends** it:

```text
taste_profiles (existing — extend, don't recreate)
  user_id                  pk, fk users.id               (exists)
  strictness_policy_id     fk policy_versions            (exists — see below)
  category_weights_json    { canonical_category: weight } (exists — this IS affinities;
                           reuse it, don't add affinities_jsonb)
  + avoidances_jsonb       { canonical_category: weight } — PASSED outcomes
  + signals_jsonb          raw recent events (capped ~200) — auditable, prunable
  + updated_signal_cursor  monotonic cursor so the mobile flush is idempotent
```

`strictness_policy_id` is a **dormant per-user demand-policy hook**: `searchMatchCandidates` already left-joins `policy_versions` through it and surfaces `policyThreshold` per want (`strictnessThresholdFor` consumes it when present). A later strictness-retune milestone can write per-user policy rows and tuning lands per-account with zero schema work — flagged here so nobody adds a second mechanism.

**Writers (append-only semantics, aggregate on read):**
- **Pile flush** — `POST /v1/demand/commands/flush-taste-signals`: mobile sends the local log once, at post-onboarding completion (replacing today's clear-and-forget); server folds categories into `category_weights_json`. Idempotent via `updated_signal_cursor` so replays don't double-count.
- **Match outcomes** — the existing `PASSED`/`CLAIM_PENDING`/`EXPIRED`/`DROPPED_STALE` transitions (already enforcing their state machine in `transitionMatch`) emit affinity deltas: claim = strong positive on the listing's `itemType`/canonical category; pass = mild negative (into `avoidances_jsonb`); expired/dropped-stale = neutral, no write. This is the label source that compounds.
- **Want declarations/edits** — declared categories count as strong explicit affinity (weighted above implicit).

**Reads:** the scorer reads affinities for candidate *re-ranking* only. Profile never enters `searchMatchCandidates` filtering — doctrine 1.

### Vocabulary alignment invariants (audited 2026-12-07)

The demand and supply sides must speak the **one taxonomy** — `CatalogCanonicalCategorySchema` (11 keys) is the stable affinity key; `itemType`/`subcategory` (47) is recorded alongside for strong signals only. Three legacy vocabularies are deliberately *not* the key space: `inferCraigslistCategory`'s kebab labels, the pile emoji map, and free-form `want.category`.

- **`canonical_category` is the affinity key** — 11 keys is the right density for sparse signals; 47-leaf affinities starve.
- **`photo-sample` emits `canonicalCategory`** — the pile's tap categories must arrive already in the canonical vocabulary (landed: endpoint reads `catalog_projection` directly; emoji fallbacks use canonical keys).
- **Extraction confidence scales profile writes** — Jev emits distributions, not scalars: a `CLAIM_PENDING` on a listing classified at p=0.55 writes less affinity weight than p=0.95. The projection needs to retain the deciding probability (additive field) for this to bind.
- **Wants get a document eventually** — the demand-side mirror of plan 15: parse free-text wants ("moving, crib, camping gear") into `itemType` affinities + effort constraints through the same question-battery machinery. Pinned here; not built in this plan's first pass.

## 4. Want effort fields + facet binding

`Want` additive fields (contract diff — additive, backward-compatible, no existing-row migration needed):

```text
effort_tolerance: "hand_carry" | "car_fit" | "truck_required" | "any"   (default any)
stairs_ok:      boolean | undefined
crew_available: boolean | undefined
```

**Facet scoring** inside the candidate scorer (`worth.ts` / match-search): each maps to a penalty, never a veto:

| catalog facet | want binding | score effect |
|---|---|---|
| `physical.sizeClass` | `effort_tolerance` | mismatch → −0.10..−0.20 by severity |
| `logistics.stairs` | `stairs_ok` | `up`/`down` when `stairs_ok=false` → −0.10 |
| `logistics.carryCrew` | `crew_available` | `crew_or_movers` when solo → −0.15 |
| `catalog.conditionGrade` | `mandateJson.conditionFloor` (already in `Want` contract, `demand.ts:13`) when present; strictness tier is the default, not a second concept | below floor → penalty scaled by distance; `full_raccoon` default is hardest |
| `scarcityClass` | — | `scarce_fast_moving` → alert urgency bonus (delivery priority, not score) |
| `freshnessHeatScore` | — | freshness multiplier on ranking within a batch |
| `itemType`/`canonicalCategory` | want category + profile affinities | replaces today's weak free-form `category` equality with taxonomy-aware alignment |

`logisticsEffortScore` doubles as the summarization of the first three rows — a single 0–1 "how much work is this pickup" the scorer and the UI share.

## 5. Embedding-text enrichment (cheap, ships with §4)

`embeddingTextForListing` currently gets title + description + category + neighborhood. Add catalog terms — `itemType`, `subcategory`, `brand`, `eraStyle`, `material`, `conditionGrade` — so a posting that says "brown thing, works" still embeds near "wooden mid-century dresser." Re-embed on verdict completion (the content hash mechanism in `listingContentHash` already detects source changes — extend the hash inputs, not the machinery).

`embeddingTextForWant` gets category/taxonomy tokens only — **effort fields stay structured, never embedded**: embeddings can't express negation ("no truck" embeds *near* "truck"), so constraint fields must bind in the scorer, not the vector.

## 6. Profile-influenced ranking

Two-stage scorer inside `matchListingAgainstWants` / `matchWantAgainstActiveListings`:

```text
candidates  = searchMatchCandidates(want)          ← unchanged: want = hard gate
baseScore   = current keywordFit + semantic + geo + worth + facet penalties   (§4)
alert       = baseScore ≥ strictnessThreshold      ← profile CANNOT admit items
rankScore   = baseScore + α·profileAffinity(itemType, canonicalCategory)
            — α small (≈0.05–0.10), tuned on the eval corpus
ordering    = rankScore orders the alert queue / feed only
```

The earlier draft let `rankScore` decide `alert` — that contradicted rank-don't-gate (profile could lift a sub-threshold candidate into alerting). Resolved: **profile moves ordering, never admission.** If a future milestone wants profile-admitted marginal items, that is a doctrine change — edit this line deliberately, don't drift into it.

`avoidances` apply the same way — negative affinity can lower rank but cannot itself produce a `PASSED` outcome; only the user passes.

**WHERE-clause guardrail:** keep the existing SQL category gate on `listings.category` (match-search.ts:201) — or widen it to `canonical_category is null or =`. Do **not** put canonical-taxonomy equality in the WHERE clause: `catalog_projection.canonicalCategory` is NULL for pre-backfill and misc-verdict rows, and a hard filter would silently exclude them. Taxonomy alignment lives in the score, never the candidate filter.

## 7. Evals — the corpus before the scorer

Following plan 13/16 machinery (fixture shape, corpus-hash-pinned artifacts, report-first):

- **M-e1 — Labeled want↔listing corpus** (`packages/evals/src/match-corpus.ts`): hand-labeled pairs `(wantInput, listingId, relevant, min_tier?)` — `min_tier` makes "chill-but-not-full_raccoon" pairs expressible, which a bare boolean can't. Bootstrapped from the golden corpus + ~50 real dev-lane listings; minimum 100 pairs so ±5-pt precision claims survive binomial noise (plan 16's own arithmetic).
- **M-e2 — Replay harness** (`match-eval.ts`): runs each want through the real `matchListingAgainstWants` against a fixture-backed repository; precision/recall at each strictness tier. CI-gateable like `eval:golden`. Optional upstream stage: write the golden fixture's verdict + `catalog_projection` into the fixture repo *before* candidate search, so golden cases flow judge→match composed — the true end-to-end replay.
- **M-e3 — Facet ablation** — same corpus, scorer with/without §4 facets; the answer to "does consuming the projection actually help" must be *measured*, not assumed.
- **M-e4 — Embedding-text ablation** — jev-ablation's trick applied to retrieval: title-only vs +catalog vs +verdict text, recall@k on the labeled pool. Must run against the **real gateway embedding port** (cost-capped live call) — never `createDeterministicEmbeddingPort`: that port is a hashed token-bag double, and token-bag recall improves mechanically when you add tokens, so it cannot honestly measure embedding-text changes.
- **M-e5 — North-star metric** — `alert→claim rate` per want/user/week surfaced in `eval-policy` output. Not CI-gated; it's the number that proves "94 scanned · 3 worth your time."

## 8. Execution order

1. M-e1 + M-e2 — labeled corpus + replay harness (**before any scorer change** — unfalsifiable otherwise)
2. §3 profile entity + pile-signal flush + outcome feedback writes
3. §4 want effort fields + facet penalties
4. §5 embedding enrichment (independent, ship whenever)
5. M-e3/M-e4 ablations → tune α and penalties on evidence
6. §6 profile ranking behind an additive policy flag, report-first (shadow-style: compute rankScore, log divergence, ship when it wins)
7. M-e5 north-star dashboard metric

## 9. Verification gate

- `pnpm test:unit` — scorer changes carry fixture tests; transition→affinity writes covered.
- `pnpm --dir packages/evals eval:match` — M-e2 green on the labeled corpus; M-e3/M-e4 ablation reports printed.
- `pnpm check:types` + `pnpm check:boundaries` — contract additions typed, no layer violations.
- Live proof on dev lane: flush a pile log → profile row written; pass/claim a match → affinity delta recorded; re-score → ordering changes without threshold violations.

## 10. Non-goals

- **Server-side anonymous pile analytics** — the deferred public-write surface from the plan-11 pin; this plan consumes converted signals only.
- **Collaborative filtering / cross-user models** — profile is per-account; population-level features are a later plan once outcome volume justifies them.
- **Notification delivery/urgency UX** — `scarcityClass` urgency affects alert ordering only; push quiet-hours and copy discipline stay with the push plan.
- **Renaming/restructuring `Match`/`Want` contracts** — additive fields only; frozen shapes stay frozen.
