# TODO — Taste Profile ⇄ Listing Matching

**Status:** ⚠️ **LARGELY RESOLVED (2026-12-08)** — kept as an audit trail; do not treat as a work queue. Plan 18's MVP demand-side spine landed in full: taste profile entity + countable ledger + reasoned-pass routing + pile flush (`fc2fe2d`), agent reranker tools × `/chat`+MCP (`bf522a4`, `5d2bb80`), `FulfillmentPort` + facet scorer (`0d99ad9`), eval corpus + facet/embedding ablations (`35340b2`, `d52e17d`, `8be2fc3`), and ledger-affinity shadow ranking (`ed4a2b2`). Remaining open items live in `plans/18-taste-profile-match-engine.md` §8 + the unchecked list below (vision extraction → Plans 15/17, M-e5 curation eval, M-e6 north-star, objective/subjective verdict split → Plan 17).

**The north star:** *a personal agent that knows what you'd bend over to pick up* — combining a **Countable Taste Ledger** (Mode A proactive alerts) with the **Hoardr Agent Harness** as an LLM reranker & relational curator (Mode B chat/MCP: *"what's good today?"*, *"modern contrast to mid-century"*).

---

## 1. What already exists (audited 2026-12-07)

### 1a. Supply & catalog substrate
- **Judge + Catalog extraction** (`domains/judge/service.ts`, `catalog-projection.ts`): every listing gets judged at ingest, extracting `itemType` (47-enum), `physical` (`sizeClass`, `dimensionsCm`, `material`, `completeness`, `quantityShape`), `logistics` (`pickupStyle`, `urgency`, `mustGoByAt`, `carryCrew`, `stairs`), `provenance` (`brand`, `eraStyle`, `originalPriceCents`), and `catalog_projection` persisted on `listings`.
- **Model-ready JPEG rendition (landed 2026-12-07):** `processListingImage` generates a max-768px `model.jpg` variant in `variantsJson` alongside WebP UI variants (excluded from client `photoResponse`), unblocking Jev image inputs and vision extraction without re-fetching source URLs.
- **Canonical listing document & write-pass:** Plan 14 deterministic write-pass + Plan 15 `HoardrListing` contract in flight.

### 1b. Demand matching & signal capture
- **Matcher fixes (landed 2026-12-07):**
  - `worth.ts` now uses a log-scaled free-item `valueScore` (high-value gems outrank low-value items) and a monotonic lexical+semantic blend (boosts exact brand/model matches without penalizing pure semantic synonyms).
  - `match-search.ts` removed the hard SQL WHERE gate on untrusted raw `listings.category`.
- **Reasoned pass capture (landed 2026-12-07):** `pass-match` & `record-match-outcome` accept optional `reason` (`not_my_style | too_far_or_heavy | bad_condition | already_have | other`), persisted to outbox + `outcome_events`.
- **Pile visual preference capture (landed 2026-12-07):** `/public/photo-sample` returns `listingId`; mobile `taste-signals.*` + `auth-item-pile.tsx` log `{ listingId, shownListingIds, category, gem, ts }` locally until onboarding flush.

### 1c. Eval infrastructure
- `packages/evals` golden harness + `jev-ablation.ts` + Plan 16 live-replay calibration work in flight.

---

## 2. Remaining gaps (tracked in `plans/18-taste-profile-match-engine.md`)

| Gap | Reality today | What's needed |
|---|---|---|
| **Taste profile entity (Physics + Countable Ledger + Constitution)** | `taste_profiles` exists in schema (`category_weights_json`), unwired; pile log clears after onboarding. | Extend `taste_profiles` with `physics_jsonb` (person-level vehicle/crew/stairs/hard-vetoes), `tag_weights_jsonb` (`dimension:value` Countable Taste Ledger), `constitution_jsonb` (steerable NL beliefs), `signals_jsonb`, and `updated_signal_cursor`; wire pile flush + reasoned-pass routing. |
| **Agent Harness reranker tools** | `search_free_stuff` omits `catalog_projection`; prompt forbids storing taste; no browse or profile tools. | Expose `catalog_projection` in `search_free_stuff`; add `browse_local_inventory` (`sinceHours`, facets, up to 60 compact cards), `get_taste_profile`, `update_taste_profile`, `record_match_feedback` across `/chat` + MCP. |
| **Countable aesthetic & effort tags + `visualSummary`** | Listings have `eraStyle` (7) + `material` (10); zero color/craft/silhouette/room/cleanability/renovation enums or visual caption. | Vision extraction pass on `model.jpg`: Closed Spine enums/ordinal scores (`aestheticStyle`, `craftTier`, `colorPalette`, `surfaceFinish`, `silhouette`, `roomContext`, `cleanability` 0–3, `renovationEffort` 0–4) + open `vibeTags[]` + 15-word `visualSummary` (`docs/TASTE_MATCH_ENGINE.md` §3). |
| **Catalog facets & Physics via `FulfillmentPort`** | `catalog_projection` sits on the listing row; `match-search.ts` / `worth.ts` don't read it yet. | Wire a thin deterministic `FulfillmentPort` stub (`docs/FULFILLMENT_ENGINE.md`) evaluating self-pickup + giver-delivery effort & sanitization/work floors against `taste_profiles.physics_jsonb`, while Taste scores `tag_weights_jsonb`. |
| **Embedding text impoverished** | `embeddingTextForListing` = title + desc + category + neighborhood. | Include `itemType`, `brand`, `eraStyle`, `material`, `conditionGrade` (+ `visualSummary` when present). Keep physics/negations structured, never embedded. |
| **Objective vs. subjective judge separation** | `match-search.ts` hard-gates on `v.verdict = 'keeper'`. | Keep objective integrity answers separate from universal `worth_alerting` in Plan 17 receipts so niche/tinkerer/salvage inventory stays reachable for matching taste profiles. |
| **First-party photo→document parity** | Plan 15 giver vision producer not built yet. | Same vision pass over `model.jpg` produces `HoardrListing` + countable tags for first-party posts. |

---

## 3. Evals needed for the complete loop

### Object-side
- [x] Golden fixture harness + `jev-ablation`.
- [ ] **Plan 16 live-replay** — calibration (per-band accuracy, Brier, AUROC), adversarial families, drift probe.
- [ ] **Catalog & taste-tag extraction eval** — labeled fixture accuracy on `itemType`, `stairs`, `craftTier`, `aestheticStyle`, `colorPalette`.
- [ ] **First-party photo→document eval** — extraction parity on sparse giver photos.

### Matching & Agent Harness side (Plan 18 §7)
- [ ] **M-e1/M-e2 Persona-divergent match eval** — ≥100 labeled `(want, listing)` pairs including ~25 listings evaluated across contrasting personas (*Design-Focused Hatchback* vs *Tinkerer w/ Truck*).
- [ ] **M-e3 Facet & physics ablation** — prove consuming `catalog_projection` + `physics_jsonb` improves precision/recall.
- [ ] **M-e4 Embedding-text ablation** — title-only vs +catalog (+`visualSummary`) against the real gateway embedding port.
- [ ] **M-e5 Agent Harness curation eval** — 15–20 conversational prompts (*"what's good today?"*, *"modern contrast to mid-century"*) over a frozen 50-listing SF snapshot.
- [ ] **M-e6 North-star metric** — `alert→claim rate` per want/user/week + outcome-label harvesting from `outcome_events`.

---

## 4. References

- `docs/TASTE_MATCH_ENGINE.md` — 6-engine system map, first-principles taste ledger, Closed Spine + Open Descriptors, TypeSafe/Jev cookbook boundaries, and Agent Harness reranker design
- `docs/FULFILLMENT_ENGINE.md` — separated fulfillment engine: `FulfillmentPort`, self-pickup, giver delivery, third-party services/at-home handyman, direction-aware PII disclosure, and fake-delivery anti-scam rules
- `plans/18-taste-profile-match-engine.md` — MVP execution spec for taste profile, countable ledger, `FulfillmentPort` stub, and Agent Harness tools
- `plans/archive/13-judge-catalog-machinery.md` — judge machinery & catalog projection
- `plans/archive/14-deterministic-write-pass.md` — deterministic write-pass & `listingState`
- `plans/15-hoardr-listing-document.md` — canonical listing document & two producers
- `plans/16-judge-confidence-honesty.md` — live calibration & drift measurement
- `plans/archive/17-jev-renderer.md` — Jev Tier-1 renderer & cookbook-aligned boundaries
