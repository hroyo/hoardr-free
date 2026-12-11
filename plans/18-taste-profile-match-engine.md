# Plan 18 — Taste profile, countable ledger & agent-harness match engine

**Status:** MVP SPINE LANDED (2026-12-08) — persisted taste_profiles (Physics + Countable Ledger + Constitution), pile flush + reasoned-pass routing, FulfillmentPort stub, ledger-affinity shadow ranking, Agent Harness reranker surface. Remaining: M-e5 curation eval, M-e6 north-star. Updated 2026-12-07 to align with `docs/TASTE_MATCH_ENGINE.md`.
**Single source of truth:** this file specifies the MVP demand-side half of the product loop — the account-scoped `taste_profiles` entity (Physics + Countable Taste Ledger + inspectable Taste Constitution), catalog-facet-aware proactive scoring calling a separated **`FulfillmentPort`** stub (`docs/FULFILLMENT_ENGINE.md`), the Agent Harness reranker tools (`browse_local_inventory`, `get_taste_profile`, `update_taste_profile`, `record_match_feedback`), the reasoned-outcome feedback loop, and the persona-divergent eval corpus that lands before scorer weights are tuned. Where silent: `ARCHITECTURE.md`, `docs/TASTE_MATCH_ENGINE.md` (6-engine map, first-principles thesis & TypeSafe/Jev cookbook boundaries), `docs/FULFILLMENT_ENGINE.md` (`FulfillmentPort` contract & future services/handyman separation), `plans/archive/13-judge-catalog-machinery.md` (catalog projection), `plans/15-hoardr-listing-document.md` (listing document + vision extraction), `plans/16-judge-confidence-honesty.md` (report-first calibration), `TODO_TASTE_PROFILE_MATCHING.md` govern.
**Ownership:** `packages/core/src/domains/demand/**` (scorer, worth assessment, taste ledger, embedding composition), `packages/core/src/read-models/match-search.ts` (candidate projection + local inventory browse), `packages/db/src/schema/demand.ts` (`taste_profiles` extensions), `apps/api/src/routes/demand.ts` (profile read/patch, pile flush, reasoned outcomes), `apps/api/src/agent-chat/tools.ts` + `apps/api/src/mcp/**` (Agent Harness reranker + taste tools), `apps/mobile/src/lib/taste-signals.*` (flush-on-conversion), `packages/evals/src/match-*.ts` (persona-divergent match + curation eval corpus). **Coordination:** `packages/contracts/**` additive fields only; `apps/api/src/routes/supply.ts` is read-only here (pile `listingId` and `model.jpg` rendition already landed).

---

## 1. The thesis — two modes over one countable substrate

Hoardr is not Netflix or Spotify: a user lives in **one city** with ~50–150 new listings/day (~30–80 eligible after geo and integrity checks). An entire day of structured local inventory fits in **~3K–5K tokens**.

Engineering backwards from *"a personal agent that knows what you'd bend over to pick up"* gives us **two complementary modes** reading the **same countable listing metadata** (`listings.attrs` + `catalog_projection`):

1. **Mode A — Proactive Alert Matcher (`$0` LLM, `<15ms`):** Answers *"94 scanned · 3 worth your time"* by combining explicit Want fit, **Countable Taste Ledger** (`dimension:value` tag overlap), **Personal Physics** friction (vehicle, crew, stairs, distance, hygiene hard-vetoes), and log-scaled Value Surprise.
2. **Mode B — The Hoardr Agent Harness (LLM Chat Reranker & Curator):** Answers *"what's good today?"* and relational queries embeddings cannot express (*"what pairs with my mid-century walnut credenza to create a modern contrast?"*) by reading the user's `taste_profiles` + 30–60 compact tagged local cards (including `visualSummary` and open `vibeTags[]`) in one turn — across both mobile `/chat` and external MCP.

**Three doctrines:**
1. **The Taste Ledger can only count what is countable.** Key affinities by `dimension:value` over closed-spine enums (`canonical_category:*`, `subcategory:*`, `era:*`, `material:*`, `brand:*`, and once vision extraction lands: `style:*`, `craft:*`, `color:*`, `silhouette:*`, `cleanability:*`, `renovation:*`) — never 11 coarse categories alone. Open `vibeTags[]` + `visualSummary` feed the LLM reranker and the user's steerable Taste Constitution.
2. **Physics belongs on the Person (want-overridable); pass reasons route to the right layer.** You don't own a truck for one want and a bike for another. Passing *"too heavy"* updates physics friction without poisoning `mid_century`; passing *"not my style"* updates style/silhouette tags without poisoning `furniture.seating`.
3. **Evals before weight tuning.** Build the labeled want↔listing + persona-divergent eval corpus before tuning scorer weights or turning on profile-biased ranking (plan 16's report-first doctrine).

## 2. Current state & audited gaps (updated 2026-12-07)

| Piece | State today | This plan |
|---|---|---|
| Pile taste signals | **Landed (2026-12-07):** `/public/photo-sample` returns `listingId`; mobile logs `{ listingId, shownListingIds, category, gem, ts }` locally, clears after onboarding | Flush full event log to `taste_profiles` on signup; look up listing tags server-side to seed the Countable Taste Ledger |
| Match pass reasons | **Landed (2026-12-07):** `pass-match` & `record-match-outcome` accept optional `reason` (`not_my_style \| too_far_or_heavy \| bad_condition \| already_have \| other`) → persisted in outbox + `outcome_events` | Route each pass reason to the right `taste_profiles` layer (style tags vs physics vs condition vs saturation) |
| Scorer math & SQL filter | **Landed (2026-12-07):** log-scaled free-item `valueScore` + monotonic lexical/semantic blend in `worth.ts`; removed raw `listings.category` SQL WHERE gate in `match-search.ts` | Consume `catalog_projection` facets + Person Physics + Countable Taste Ledger in scorer |
| Model image rendition | **Landed (2026-12-07):** `processListingImage` writes max-768px `model.jpg` alongside WebP variants (excluded from UI `photoResponse`) | Consumed by Plan 15/17 vision pass for closed taste enums + open `vibeTags[]` + 15-word `visualSummary` |
| Taste profile entity | **Landed (2026-12-08, `fc2fe2d`):** `taste_profiles` extended (`physics_jsonb`, `tag_weights_jsonb`, `constitution_jsonb`, `signals_jsonb`, `updated_signal_cursor` — pushed to dev Neon) + `taste-ledger.ts` reason routing + pile flush + want-declaration seed | — |
| Agent Harness reranker | **Landed (2026-12-08, `bf522a4` + `5d2bb80`):** `search_free_stuff` carries flattened catalog facets; `browse_local_inventory` + `get_taste_profile` + `update_taste_profile` + `record_match_feedback` live on `/chat` + MCP; `workflow.ts` taste line now points at `update_taste_profile` as the auditable destination | — |
| Embedding text | **Landed (2026-12-08, `0d99ad9`):** `itemType`/`subcategory`/`brand`/`eraStyle`/`material` in `embeddingTextForListing`; `catalogAttrs` in `listingContentHash` → re-embed on re-projection. **M-e4 measured:** enrichment moves cosine similarity by ~0.001 — kept for hash-correctness, not a quality lever | — |
| Eval corpus | None | Labeled want↔listing + ~25 persona-divergent pairs + conversational curation prompts |

## 3. The taste profile entity (`UserTasteDocument`)

`packages/db/src/schema/demand.ts` — extend the existing `taste_profiles` table (line 62):

```text
taste_profiles (existing — extend, don't recreate)
  user_id                  pk, fk users.id                         (exists)
  strictness_policy_id     fk policy_versions                      (exists — dormant per-user policy hook)
  category_weights_json    { canonical_category: weight }          (exists — kept for backward compat / coarse summary)
  + physics_jsonb          { anchors?, vehicle, carryCrew, stairsTolerance, pickupSchedule,
                             minCleanability, maxRenovationEffort, hardVetoes[] }
                           — Person-level friction dials (wants may override via mandateJson)
  + tag_weights_jsonb      { "dimension:value": { pos, neg, lastSeenAt, exemplarListingIds[] } }
                           — Countable Taste Ledger across canonical_category, subcategory, era, material,
                             brand, and additive style/craft/color/silhouette/cleanability/renovation tags
  + constitution_jsonb     { aesthetics?, lifeContext?, antiTastes[], ownedPiecesNote?, provenance[] }
                           — Inspectable, human/agent-steerable NL beliefs (never clobbers explicit user edits)
  + signals_jsonb          recent raw events (capped ~200, including listingId + shownListingIds + reason)
  + updated_signal_cursor  monotonic cursor for idempotent mobile pile flush
```

`strictness_policy_id` remains the dormant per-user demand-policy hook (`searchMatchCandidates` already left-joins `policy_versions` through it).

**Writers (append-only signal log, deterministic aggregation):**
- **Pile flush** — `POST /v1/demand/commands/flush-taste-signals`: mobile sends the local `{ listingId, shownListingIds, category, gem, ts }` log once at onboarding completion; server looks up each tapped listing's countable tags and folds them into `tag_weights_jsonb` (idempotent via `updated_signal_cursor`).
- **Reasoned match outcomes** — `PASSED(reason)` / `CLAIM_PENDING` / `EXPIRED` / `DROPPED_STALE`:
  - `CLAIM_PENDING` → strong positive (`pos += 6`) across the listing's countable tags, scaled by extraction confidence when available (Jev probability).
  - `PASSED` with `reason = "not_my_style"` → negative (`neg += 3`) on style/silhouette/finish/craft/era tags only (never coarse category).
  - `PASSED` with `reason = "too_far_or_heavy"` → tightens `physics_jsonb` effort penalty (never style tags).
  - `PASSED` with `reason = "bad_condition"` → tightens `maxRenovationEffort` / `minCleanability` / condition floor.
  - `PASSED` with `reason = "already_have"` → records Hoard saturation without penalizing taste.
  - `PASSED` with no reason → mild negative on leaf/style tags only.
  - `EXPIRED` / `DROPPED_STALE` → neutral, no write.
- **Want declarations & Agent/Human edits** — declared wants add positive affinity on matched taxonomy tags; `update_taste_profile` patches `physics_jsonb` and `constitution_jsonb` directly with auditable `provenance`.

## 4. Person Physics + Separated `FulfillmentPort` (MVP Stub)

**Boundary rule (`ARCHITECTURE.md` + `docs/FULFILLMENT_ENGINE.md`):** Taste owns *Desire*; Fulfillment owns *Friction & Delivery/Service Execution*. To keep them independently evolvable without violating domain boundaries (`domains/demand` never imports `domains/transactions` internals), define a thin **`FulfillmentPort`** interface (`estimateBestPlan(req)` + `listPlans(req)`) injected into `DemandService`:

- **MVP implementation (~50 lines, pure deterministic, `<1ms`, `$0`):** `createSelfAndGiverFulfillmentPort()` evaluates self-pickup friction + sanitization/work floors + optional giver delivery offer from `catalog_projection` + `taste_profiles.physics_jsonb` (with per-want overrides from `wants.mandate_json`).
- **Post-MVP swap (zero changes to Taste or Judge):** plug third-party van haulers, at-home handymen, and cleaners into the Fulfillment Engine behind the exact same `FulfillmentPort`.

| Catalog / Physical facet | Person / Want binding (evaluated inside `FulfillmentPort`) | Score / Feasibility effect |
|---|---|---|
| `cleanability` (named levels `hard_to_sanitize` → `wipe_or_dishwasher`, ordered; Jev `Score` `0..3` maps to names at the answer boundary) | `physics.minCleanability` | Below user's sanitization floor → `feasible: false` (kills mattresses/unwashable items at $0) |
| `renovationEffort` (named levels `zero_work` → `heavy_restoration_or_salvage`, ordered; Jev `Score` `0..4` maps to names at the answer boundary) | `physics.maxRenovationEffort` (or want override) | Exceeds user's work tolerance → `feasible: false` or sharp penalty (`zero_work` users can require `P(zero_work) >= 0.7` once Jev `Score` lands) |
| `sizeClass`, `weightClass`, `stairs`, `carryCrew`, `disassembles`, `fragility`, `handoffSetting`, `setupAndHiddenCost`, `takeAllRequired`, `environmentExposure` | `physics.vehicle`, `physics.carryCrew`, `physics.stairsTolerance`, `physics.allowInsideHomeEntry`, optional `giverOffers` | Summarized into `bestPlan.userEffortScore` (0..1) + `bestPlan.totalFeeCents` + `bestPlan.summary` (replaces ad-hoc penalty math inside `worth.ts`) |
| `craftTier` / `canonicalCategory` | `physics.hardVetoes` (explicit user vetoes, e.g. `craftTier:budget_flatpack`) | Hard gate in SQL (only for explicit user vetoes) |
| `conditionGrade` | `mandateJson.conditionFloor` (or strictness default) | Below floor → scaled penalty (relaxed when `maxRenovationEffort >= cosmetic_refresh`) |
| `scarcityClass` & `freshnessHeatScore` | — | Handed to Attention & Pacing rules (delivery urgency / batch tie-break) |
| Countable tags (`itemType`, `eraStyle`, `material`, `brand`, + future `aestheticStyle`, `craftTier`, `colorPalette`, `silhouette`) | `tag_weights_jsonb` (Countable Taste Ledger — Taste Engine) | Replaces weak free-form category equality with taxonomy & taste alignment |

## 5. Agent Harness Reranker Tools (`/chat` + MCP Parity)

Expose the **same structured substrate** to both the first-party `WorkflowAgent` (`apps/api/src/agent-chat/tools.ts`) and external MCP clients (`apps/api/src/mcp/**`):

1. **Enrich `search_free_stuff` + add `browse_local_inventory`:**
   - Return `catalog_projection` fields (`canonicalCategory`, `subcategory`, `material`, `eraStyle`, `brand`, `sizeClass`, `pickupStyle`, `stairs`, `carryCrew`, `mustGoByAt`, plus `aestheticStyle`, `craftTier`, `colorPalette`, `vibeTags`, `visualSummary` as extraction lands) on compact ~60-token cards.
   - Support `sinceHours`, `canonicalCategory`, `eraStyle`, `material`, `maxSizeClass`, `maxDistanceKm`, and `limit` (up to 60 — ~3K tokens total) so the agent can answer *"what's good today?"* and *"what pairs with mid-century walnut for a modern contrast?"* in a single turn.
2. **Add `get_taste_profile` & `update_taste_profile`:**
   - Let the agent read the human's Physics, top Countable Taste Ledger tags, and Taste Constitution at turn start, and persist explicit taste/physics corrections (*"I only have a Honda Fit"*, *"no IKEA flatpack"*, *"I own a walnut credenza"*) with provenance instead of burying them in chat history.
3. **Add `record_match_feedback`:**
   - Let chat/MCP record reasoned passes (`not_my_style | too_far_or_heavy | bad_condition | already_have`) or saves directly into the same outcome ledger.

*(Post-MVP Jev upgrades documented in `docs/TASTE_MATCH_ENGINE.md` §4: Jev `basic_memory` Noul gate to detect unprompted taste facts in chat, and Jev `skill_suggestion` progressive disclosure once active city listings exceed ~60–100/day.)*

## 6. Embedding-Text Enrichment & Profile Ranking Policy

- **Listing embedding text** (`embeddingTextForListing`): `itemType`, `subcategory`, `brand`, `eraStyle`, `material` landed (`0d99ad9`) with `catalogAttrs` in `listingContentHash` → re-embed on re-projection. **M-e4 measured (`8be2fc3`):** enriched text moves cosine similarity ~0.001 — catalog quality lives in the *structured* attrs, not embedded text; semantic similarity is a rerank signal, not an admission gate (0.514 mean irrelevant-pair similarity kills absolute thresholds).
- **Want embedding text** (`embeddingTextForWant`): query + taxonomy tokens only — **physics/effort and negations stay structured, never embedded**.
- **Proactive Mode A admission vs. ranking (Phase 1 conservative policy):**
  - Keep explicit `Want` + `baseScore` (now including facet & physics fit) as the admission gate for proactive alerts in Phase 1; `rankScore = baseScore + α·ledgerAffinity(listingTags)` reorders alerts/feeds and is evaluated shadow-style first.
  - Want-free **Taste Discovery** alerts (admitting high-ledger / high-value-density serendipity gems without a keyword want) remain behind an explicit policy flag & user toggle until the eval corpus proves precision.

## 7. Evals — Corpus Before Tuning

Following Plan 13/16 machinery (corpus-hash-pinned artifacts, report-first):

- **M-e1 — Labeled Match & Persona-Divergence Corpus** (`packages/evals/src/match-corpus.ts`): minimum 100 hand-labeled `(wantInput, listingId, relevant, min_tier?)` pairs from real dev-lane SF listings + golden fixtures, **including ~25 listings labeled against at least two contrasting personas** (e.g., *Design-Focused Hatchback* vs *Tinkerer w/ Truck*) so personalization is falsifiable from day 1.
- **M-e2 — Replay Harness** (`match-eval.ts`): runs real `matchListingAgainstWants` over a fixture-backed repo; reports precision/recall per strictness tier and persona separation.
- **M-e3 — Facet & Physics Ablation:** same corpus with/without §4 catalog + physics facets — prove consuming `catalog_projection` helps.
- **M-e4 — Embedding-Text Ablation:** title-only vs +catalog (+visualSummary) against the **real gateway embedding port** (cost-capped; never `createDeterministicEmbeddingPort`).
- **M-e5 — Agent Harness Curation Eval:** 15–20 realistic chat curation prompts (*"what's good today?"* per persona, *"modern contrast to mid-century"*, *"fits in a Honda Fit solo"*) over a frozen 50-listing SF snapshot — checking groundedness, physics compliance, and relational/contrast relevance.
- **M-e6 — North-Star Metric:** `alert→claim rate` per want/user/week in `eval-policy` output.

## 8. Execution Order

1. ✅ **`bf522a4`** — `search_free_stuff` enriched + `browse_local_inventory` in `/chat` & MCP.
2. ✅ **`35340b2` + `464942f`** — M-e1 corpus (24 wants × 33 listings = 792 pairs, 576 persona-divergent) + M-e2 replay harness; baseline: 97.1% agreement / 52% precision.
3. ✅ **`fc2fe2d` + `5d2bb80`** — §3 profile entity + countable ledger (reason routing) + pile flush + the three reranker tools.
4. ✅ **`0d99ad9`** — `FulfillmentPort` deterministic stub consumed by `rankCandidates` (feasibility gate on declared physics + bounded effort penalty) + embedding enrichment.
5. 🟡 **Partial:** M-e3 (`d52e17d`) measured facets: +3.1pt precision, 0 FNs; M-e4 (`8be2fc3`) measured embedding text: **negative result** (attrs-in-text ≈ +0.001 similarity — the lever is structured attrs, not embedded text; semantic similarity is a rerank signal, not a gate — supports §6's rankScore design). `ed4a2b2` landed `rankScore = baseScore + α·ledgerAffinity` shadow ordering (α=0.08, recorded in `worthComponentsJson`). **Remaining:** M-e5 agent curation eval.
6. ⏳ **M-e6** north-star `alert→claim` — needs production traffic.

## 9. Verification Gate

- `pnpm test:unit` — facet/physics scoring, reasoned-pass routing to the right profile layer, pile flush idempotency, and new agent tools covered.
- `pnpm --dir packages/evals eval:match` — M-e2 green on labeled + persona-divergent corpus; M-e3/M-e4 reports printed.
- `pnpm check:types` + `pnpm check:boundaries` — additive contracts typed, zero layer violations.
- Live proof on dev lane: flush pile taps (with `listingId`) → `tag_weights_jsonb` populated; pass with `reason: "too_far_or_heavy"` vs `"not_my_style"` → updates distinct layers; ask `/chat` *"what's good today?"* and *"modern contrast to mid-century"* → grounded cards referencing real `catalog_projection` facets.

## 10. Non-Goals & Engine Boundaries (Deferred to Post-MVP per `docs/TASTE_MATCH_ENGINE.md` & `docs/FULFILLMENT_ENGINE.md`)

- **Full Fulfillment Engine (Engine 3):** Third-party van haulers, at-home handymen, cleaners, paid service quoting, and multi-leg `claims.settlement_id` escrow (MVP ships only the thin deterministic `FulfillmentPort` stub).
- **Full Attention & Pacing Engine (Engine 4):** Quiet hours, dynamic weekly push budgets, fatigue decay, and morning LLM digests (MVP keeps strictness thresholds + durable in-app notification rows).
- **Full Trust & Allocation Engine (Engine 5):** Karma reputation, no-show scoring, reseller suppression, and multi-claimant fair allocation (MVP keeps CAS + lease expiry + reports + fake-delivery-fee scam guard).
- **Full Value, Hoard & Exchange Engine (Engine 6):** Live comp-value calibration, automated Hoard saturation graphs, promoter campaigns, paid complements, and barter rings.
- Multimodal image-vector centroids (`gemini-embedding-2` / SigLIP), Stage-2 Jev per-pair cross-scoring on every ingested listing, and multi-item curb-pile `Box` detection.
- Renaming/restructuring frozen `Match`/`Want` contracts (additive fields only).
