# TODO — Taste Profile ⇄ Listing Matching

**Status:** working document — the object-judging half of this pipeline **already exists end to end**. This file records the audited current state, the actual gaps for taste-profile matching, and the complete eval inventory needed for a true end-to-end user+object loop. Owned collectively — edit it as pieces land.

**The task (2026-12-07):** every listing Hoardr ingests or creates must run through eval — full categorization + review → verdict on whether to accept it — and produce enough structured metadata to later match objects against user taste profiles.

---

## 1. What already exists (audited 2026-12-07, branch `feature/judge-catalog-m1`)

### 1a. The object pipeline — every listing already gets judged at ingest

Both producers run the identical sequence (`apps/api/src/routes/supply.ts`):

```
external ingest (commands/ingest-external)     first-party create (POST /listings)
                └─► ingest/create listing
                    └─► attach photos
                    └─► judge.judgeListing(listing)           ← the "eval"
                    └─► writeCatalogProjection                ← the metadata
                    └─► reject → status=REJECTED, stop
                    └─► else  → demand.matchListingAgainstWants ← matching fires immediately
```

- **Judge = deterministic gates + Tier-1 typed battery** (`domains/judge/service.ts`, `ports/llm/judge-model-port.ts`). The model never decides the verdict — it answers strict typed questions; pure gate logic maps answers + policy → `keeper` / `needs_review` / `reject`, with an auditable `JudgeReceipt`.
- **Full categorization already runs**: `catalog` extraction — `itemType` (47-enum canonical taxonomy), `physical` (sizeClass, dimensionsCm, material, completeness, quantityShape), `logistics` (pickupStyle, urgency, mustGoByAt, carryCrew, stairs), `provenance` (brand, eraStyle, originalPriceCents) — plus `normalizedCategory`, `conditionGrade`, fair-value range, `confidence`, `evidenceSufficient`, `injectionAttempt`, `offersLiveAnimal`, `scamSignals`, `hazardSignals`, `junkSignals`.
- **Catalog projection** (`domains/judge/catalog-projection.ts`) derives `canonicalCategory`, `subcategory`, `logisticsEffortScore`, `scarcityClass`, `freshnessHeatScore` → persisted on the listing row (`listings.catalog_projection` jsonb).
- **Canonical listing document** (plan 15, in flight): one `HoardrListing` contract for both producers — scraped parser today, giver photo→document extraction tomorrow. Same battery, same gates.

### 1b. The matching pipeline — want ⇄ listing today

`demand.matchListingAgainstWants` → `read-models/match-search.ts` candidate pool → scored on:

- `keywordFit` — token overlap on title/description/category/neighborhood + price bonus (`domains/demand/worth.ts`)
- `semanticSimilarity` — embedding cosine (gemini-embedding-001, 1536 dims). **Listing embedding text = title + description + category + neighborhood only — catalog facets are NOT embedded**
- `geoEligible` — haversine vs want radius
- `assessWorth` — deal margin vs judge fair-value range
- strictness thresholds (`chill` 0.45 / `balanced` 0.55 / `full_raccoon` 0.72)

→ `Match` rows → `ALERTED` → notification surfaces. Match statuses give us implicit outcome labels: `PASSED`, `CLAIM_PENDING`, `EXPIRED`, `DROPPED_STALE`.

### 1c. The taste signal — brand new, thin

- Sign-in pile taps → anonymous device-local log (`apps/mobile/src/lib/taste-signals.*`, 60-event cap) → opt-in category chips on post-onboarding → cleared after first want. **Nothing persists as a profile; nothing accumulates.**
- Revisit pin lives in `plans/11-mobile-native-app.md` §9.

### 1d. Eval infrastructure that exists

- `packages/evals` — golden harness: hand-labeled fixtures replayed through the *real* pipeline with canned Tier-1 answers; pass/fail gate on disagreement, schema failures, compromised-injection keepers. Proves our **deterministic code** is stable.
- `packages/evals/jev-ablation.ts` — live-model A/B/C/D: RAW text vs IMG vs DOC vs DOC+IMG state quality through `typesafe-ai/jev-1.14.0`, per-question answer means + sharpness.
- Plan 16 (`plans/16-judge-confidence-honesty.md`) — pending live-model measurement layer: confidence calibration AUROC/Brier, per-band accuracy, adversarial fixture families, drift probe.
- `test:unit` — tier1/rescue/world-drift/dedupe/revalidation test coverage.

## 2. The actual gaps for taste-profile matching

| Gap | Reality today | What's needed |
|---|---|---|
| **Taste profile entity** | Signals → want seeds → deleted. No profile exists. | A persisted `taste_profile` (account-scoped): accumulated category affinities from pile taps, want contents, and match outcomes (`PASSED` = negative, `CLAIM_PENDING` = positive). Server-side, lane-scoped. |
| **Catalog facets unused in matching** | `catalog_projection` sits on the row; match-search never reads it. | Fold catalog facets into scoring: itemType↔want-category alignment, `conditionGrade` floor per strictness tier, `stairs`/`carryCrew`/`sizeClass` vs user effort tolerance, `scarcityClass`/`freshnessHeat` for alert urgency. |
| **Embedding text impoverished** | Embedding input = title+desc+category+neighborhood. | Include catalog extraction terms (itemType, brand, eraStyle, material) and verdict-safe fields so semantically thin CL posts still embed well. |
| **Taste → matching path** | Only the explicit want reaches `matchListingAgainstWants`. | Profile as an additional matcher input: implicit affinities bias ranking below alert threshold (rank, don't gate) — taste should order candidates, not hide them. |
| **Outcome feedback loop** | Match statuses exist but nothing learns from them. | Emit profile updates on `PASSED`/`CLAIM_PENDING`/`EXPIRED` transitions — the strongest future label source. |
| **First-party extraction parity** | Plan 15 doc says giver photos → document. Not built. | Vision extraction pass producing the same document/battery answers so first-party listings carry the same matchable metadata. |
| **Effort/constraint side of wants** | Wants carry geo + price caps only. | Want fields for effort tolerance (can carry alone? has a truck? stairs ok?) — catalog logistics facets have nothing to bind to. |

## 3. Evals needed for a complete end-to-end loop

### Object-side (exists / partial)
- [x] Golden fixture harness — deterministic-layer correctness gate.
- [x] `jev-ablation` — which state representation (RAW/IMG/DOC/DOCIMG) produces the best judge answers.
- [ ] **Plan 16 live-replay** — confidence calibration (per-band accuracy, Brier, AUROC), adversarial families, drift probe.
- [ ] **Catalog-extraction quality eval** — the battery's *extraction* answers are unmeasured: judge verdicts get eval'd, but is `itemType` right? `stairs` right? Needs labeled fixture set for extraction fields specifically.
- [ ] **First-party photo→document eval** — same questions on giver photos (once built): does sparse-input extraction hit CL-text extraction quality?

### Matching-side (missing entirely)
- [ ] **Want↔listing relevance eval** — labeled pairs (want, listing, relevant?) replayed through `matchListingAgainstWants`; precision/recall at each strictness tier. No labels exist yet — bootstrap from golden corpus + hand labels.
- [ ] **Facet-value eval** — does consuming `catalog_projection` facets beat keyword+embedding alone? Offline A/B on the candidate scorer, same labeled pairs.
- [ ] **Embedding-text ablation** — same trick as jev-ablation: title-only vs +catalog vs +verdict text, measured on retrieval recall over the labeled pool.

### Taste-side (missing entirely)
- [ ] **Signal→want seed quality** — do pile-derived category chips produce usable wants? Proxy metric once live: chip acceptance rate, edit rate, want survival.
- [ ] **Profile consistency eval** — synthetic users (seeded pile history + declared wants) → does the profile surface the same categories it was fed? Guard against the aggregation math drifting.
- [ ] **Taste-vs-want ablation** — does adding profile ranking beat want-only ordering on the labeled pairs?

### End-to-end (the north star)
- [ ] **Funnel→match conversion eval** — the full loop: guest digs pile → converts → want seeded → listings judged → matches alerted → outcome. Metric: **alert→claim rate** (alerts the user actually claims) — "94 scanned · 3 worth your time" is only true if the 3 are right.
- [ ] **Outcome-label harvesting** — `PASSED`/`CLAIM_PENDING`/`EXPIRED` transitions need to land in an eval-usable store so tomorrow's labels write themselves.

## 4. Suggested build order

1. **Taste profile entity + outcome feedback** — persist accumulated signals account-side; wire `PASSED`/`CLAIM_PENDING` transitions as profile writes. Without this there is nothing to match against.
2. **Want effort fields** — give catalog logistics facets something to bind to.
3. **Match scorer consumes catalog facets** — biggest metadata-payoff-per-line; the data already exists.
4. **Labeled matching eval set** — must exist before #3 can be honestly measured; bootstrap from golden corpus.
5. **First-party photo→document** (plan 15 producer) — parity for direct posts.
6. Profile-influenced ranking (rank, don't gate) — only after evals exist to prove it helps.

## 5. References

- `plans/13-judge-catalog-machinery.md` — judge machinery + artifact shapes
- `plans/14-deterministic-write-pass.md` — state/prompt construction
- `plans/15-hoardr-listing-document.md` — canonical listing document, two producers
- `plans/16-judge-confidence-honesty.md` — live-model calibration layer (pending)
- `plans/11-mobile-native-app.md` §9 — pile taste-signal revisit pin
- `apps/mobile/src/lib/taste-signals.*` — anonymous local signal store
