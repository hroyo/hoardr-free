# TASTE_MATCH_ENGINE — First-Principles Subjective Match Engine

**Status:** **Working source of truth** for the judge → match pipeline (2026-12-09). This doc + the code describe the system; `plans/` is landed history. Where this doc and `plans/*.md` disagree, the code wins and this doc gets corrected.
**Tier:** `docs/` — narrative & design space. Where anything conflicts with canonical contracts (`PRODUCT.md`, `ARCHITECTURE.md`, `BUILD_PLAN.md`), those win until updated.

---

## 1. North Star & Scale Reality: Hoardr Is NOT Netflix or Spotify

> **A personal agent that knows what you'd bend over to pick up — and can curate, pair, contrast, and reason with you in chat.**

Engineering backwards from that goal starts with three realities of Hoardr's domain:

1. **City-scale volume is tiny (~50–150 new listings/day per metro).**
   - Netflix/Spotify/Mercari solve *retrieve 10 from 100,000,000*.
   - A Hoardr user lives in **one city**. After geo and objective integrity filtering, there are at best **30–80 real new eligible listings per day** (~150–400 active total).
   - **Consequence:** An entire day's worth of structured city inventory fits comfortably inside **one LLM context window (~3K–5K tokens)**. Over-engineering two-tower neural networks, k-means centroid trainers, or multi-stage ML retrieval pipelines solves the wrong scale problem.

2. **The new form factor is the Hoardr Agent Harness (LLM Chat Reranker & Curator).**
   - Users don't only configure static alerts — they talk to their agent:
     - *"What's good today?"*
     - *"What would pair well with my mid-century walnut credenza and create a modern contrast?"*
     - *"Find me 3 things I can grab in one Honda Fit trip this Saturday for a moody home office."*
   - **Cosine similarity cannot do contrast or pairing.** Similarity to `"mid-century"` returns *more mid-century*, never the sleek matte-black steel lamp or sculptural white ceramic piece that creates a *modern contrast*.
   - Relational taste — **contrast, pairing, juxtaposition, room cohesion, mood, trip bundling** — is an **LLM reasoning & reranking task** over rich structured local inventory.

3. **Law of the Taste Ledger: you can only count what is *countable*.**
   - *"User taps mid-century things"* is only computable if listings carry the **enumerable tag `mid_century`**.
   - *"User passes on bulky flatpack furniture, won't touch anything that needs repair, and only takes wipeable/washable items"* requires countable enums (`craftTier`, `aestheticStyle`, `colorPalette`, `surfaceFinish`, `silhouette`, `material`, `roomContext`, `cleanability`, `renovationEffort`) — not just 11 coarse categories (`furniture.seating`, `home_goods`).
   - Rich listing metadata is the **single shared substrate** consumed by (a) the countable **Taste Ledger**, (b) the fast **Proactive Alert Matcher**, and (c) the **Hoardr Agent Harness**.

---

## 2. The Core Equation: Personal "Bend-Over" Utility

Whether human $u$ will actually bend over to pick up free listing $i$ at time $t$ is a **subjective net utility decision**, not universal listing quality:

$$U_u(i, t) = \underbrace{V_u^{\text{aesthetic}}(i) + V_u^{\text{functional}}(i, t) + V_u^{\text{treasure}}(i)}_{\text{Personal Pull (Desire)}} - \underbrace{\Big(C_u^{\text{logistics}}(i, t) + C_u^{\text{uncertainty}}(i) + C_u^{\text{attention}}(u, t)\Big)}_{\text{Personal Friction (Cost of Bending Over)}}$$

- **$V_u^{\text{aesthetic}}$:** Visual, craft, and style resonance — plus relational fit with what they already own (harmony *or* deliberate contrast).
- **$V_u^{\text{functional}}$:** Active wants, life context, active room/project bundles, minus **Hoard saturation** (don't alert a 2nd dining table right after they claimed one).
- **$V_u^{\text{treasure}}$:** Subjective bargain/scarcity/tinkerer thrill (*"someone is giving THAT away?!"*).
- **$C_u^{\text{logistics}}$:** Personal physics — vehicle (`walk | bike | compact_car | suv | truck`), solo vs crew, stairs, distance from home/work, and pickup schedule overlap (`mustGoByAt`).
- **$C_u^{\text{uncertainty}}$:** Personal condition, repair, and hygiene boundaries (tinkerer vs turnkey; used mattress/upholstery vetoes).
- **$C_u^{\text{attention}}$:** Interruption budget — push now (scarce gem) vs quiet feed vs chat-on-demand.

### Separation of Authority: The 6-Engine System Map

Hoardr stays clean by keeping **six orthogonal engines** decoupled behind thin contracts (three active in MVP; three kept as thin deterministic stubs until usage justifies full engines):

| # | Engine | One-line Job | MVP State |
|---|---|---|---|
| **1** | **Supply & Judge Engine** *(Plans 13–17)* | *"What IS this object, is it real/safe, and what are its objective facts?"* | **Active MVP** — emits `HoardrListing`, Closed Spine, Open Descriptors, and factual origin physicals (never routing/service logic) |
| **2** | **Taste & Match Engine** *(this doc + Plan 18)* | *"How much does THIS person WANT this object?"* | **Active MVP** — Countable Taste Ledger, Constitution, Mode A proactive matcher + Mode B Agent Harness reranker |
| **3** | **Fulfillment Engine** *(`docs/FULFILLMENT_ENGINE.md`)* | *"HOW does it get from Giver → Recipient's home, clean & working, at what effort/cost?"* | **Thin MVP stub (`FulfillmentPort`)** — self-pickup + giver-delivery estimator; post-MVP adds third-party haulers, at-home handymen, cleaners, and multi-leg escrow |
| **4** | **Attention & Pacing Engine** *(Notifications / Digests)* | *"WHEN and HOW should we interrupt this human — push now, quiet feed, or wait for chat?"* | **Thin MVP rules** — strictness threshold + durable in-app notifications; post-MVP adds quiet hours, alert budgets, fatigue decay, scarcity-race urgency |
| **5** | **Trust, Safety & Allocation Engine** *(Reputation / Fair Claiming)* | *"WHO gets a scarce gem when 10 people want it — and can both sides be trusted?"* | **Thin MVP rules** — first-claim-wins CAS, lease expiry, reports, trust tiers, fake-delivery-fee scam guard; post-MVP adds karma, no-show penalties, reseller/bot suppression, zero-dollar allocation |
| **6** | **Value, Hoard & Exchange Engine** *(Comps / Inventory / Monetization)* | *"What is it worth, what does the user own, and how does value settle?"* | **Thin MVP** — judge fair-value bands + claim history; post-MVP adds live comps, Hoard saturation/re-gift relay, promoter giveaways, paid complements, barter rings |

A universal `worth_alerting` desirability veto inside Engine 1 destroys niche treasure (salvage walnut planks, vintage parts/repair audio, refinishable teak) before Engine 2 ever sees it. Similarly, hardcoding delivery/service pricing inside Engine 2 or mixing notification fatigue into taste score corrupts both — Engine 2 asks Engine 3 (`FulfillmentPort`) for friction and hands winners to Engine 4 (Attention & Pacing).

---

## 3. Two-Tier Listing Metadata: Closed Spine + Open Descriptors

Neither pure closed enums nor pure open tags win alone:
- **Pure closed enums** flatten the long tail (`dieter_rams`, `boucle`, `terrazzo`, `tapered_legs`, `brass_pulls`, `mushroom_lamp`, `chrome_cantilever`, `live_edge`) that makes an LLM reranker feel like an interior designer.
- **Pure open tags** fragment across synonyms (`mid-century`, `MCM`, `1960s_danish`, `mid_century_modern` → count = 1 each, breaking the Taste Ledger), break deterministic hard vetoes (`"queen_sleep_pad"` leaks past `no_mattress`), and cannot be emitted by Jev.

Every eligible listing therefore carries **two complementary layers** stored in `listings.attrs` (already GIN-indexed) + `catalog_projection`:

### Layer A — The Closed Spine (small, stable enums — **countable, SQL-gateable, Jev-native**)
Landed in `listings.attrs` (`packages/contracts/src/domains/catalog.ts`, post-pruning): exactly **8 keys** — `sizeClass`, `dimensionsCm`, `material` (10), `quantityShape`, `carryCrew`, `weightClass`, `cleanability`, `renovationEffort` — plus `canonicalCategory`/`subcategory`/`itemType` at the `catalog_projection` top level. Pruned 2026-12-10 (never re-introduce as landed without a producer pass): `completeness`, `pickupStyle`, `urgency`, `mustGoByAt`, `stairs`, `brand`, `eraStyle`, `originalPriceCents`, `environmentExposure`, `provenance`, `deadlineText` — the consumers stay wired for them as dormant future vocabulary.

Additive closed taste enums (each ~5–12 options + honest `other`/`unknown` exit — Jev `Choice` / parallel `Noul` native):

| Dimension | Enumerable Vocabulary (Draft — validate on real SF listings) | Job |
|---|---|---|
| **`aestheticStyle`** *(1–2)* | `mid_century`, `scandinavian`, `minimalist`, `modern_contemporary`, `industrial`, `bauhaus_brutalist`, `art_deco`, `vintage_retro`, `antique_ornate`, `boho_organic`, `rustic_farmhouse`, `traditional_classic`, `japandi_wabi`, `eclectic_quirky`, `utilitarian_generic` | Countable design grammar + contrast queries (`mid_century` ↔ `minimalist` / `industrial` / `bauhaus_brutalist`). |
| **`craftTier`** *(1)* | `heirloom_designer`, `solid_craft`, `everyday_decent`, `budget_flatpack`, `diy_salvage`, `unknown` | #1 subjective quality separator in free stuff (solid joinery / designer vs IKEA Lack / particle board). |
| **`colorPalette`** *(1–3)* | `warm_wood`, `dark_wood`, `light_wood`, `black_charcoal`, `white_cream`, `neutral_gray_beige`, `earth_tone`, `brass_gold`, `chrome_steel`, `bold_color`, `clear_glass`, `multicolor` | Color taste + visual contrast (`warm_wood` contrasted with `black_charcoal` + `chrome_steel`). |
| **`surfaceFinish`** *(1–2)* | `matte`, `glossy`, `natural_raw`, `woven_rattan`, `upholstered_plush`, `leather_patina`, `painted`, `metal_brushed`, `ceramic_stone`, `distressed` | Tactile/surface feel (`matte` + `ceramic_stone` vs `glossy` / `upholstered_plush`). |
| **`silhouette`** *(1)* | `sleek_low_profile`, `sculptural_statement`, `clean_geometric`, `plush_bulky`, `ornate_detailed`, `compact_slim`, `modular_stackable`, `unknown` | Space & form feel (*"sleek_low_profile"* for small spaces, *"sculptural_statement"* for contrast). |
| **`roomContext`** *(1–3)* | `living_room`, `dining`, `bedroom`, `home_office`, `kitchen_coffee`, `entryway`, `nursery_kids`, `patio_garden`, `garage_workshop`, `hobby_creative` | One-query room scoping (*"what's good for my living room today?"*). |
| **`cleanability`** *(named enum, ordered `hard_to_sanitize < spot_or_steam_clean < machine_washable < wipe_or_dishwasher`)* | `hard_to_sanitize` (mattress, pillow, foam/plush, porous soiled fabric), `spot_or_steam_clean` (upholstered sofa/chair, rug), `machine_washable` (removable slipcover, linens, clothing), `wipe_or_dishwasher` (metal, glass, ceramic, sealed wood, plastic — 2-min wipe/wash) | Directly answers *"can I easily wash/disinfect this?"* — enables zero-cost SQL floors (e.g. `minCleanability >= machine_washable` kills mattresses & soiled upholstery automatically) and scopes future cleaning/laundry services. Stored as the **named level string** (JSON/SQL/GIN-readable, matches `FulfillmentPort`); Jev asks an ordinal `Score` `0..3` and the answer boundary maps level → name. |
| **`renovationEffort`** *(named enum, ordered `zero_work < light_prep < cosmetic_refresh < functional_repair < heavy_restoration_or_salvage`)* | `zero_work` (ready to use as-is), `light_prep` (10–30 min wipe/wash/tighten screws), `cosmetic_refresh` (weekend sand/oil/paint/steam-clean), `functional_repair` (tools/parts/electrical fix), `heavy_restoration_or_salvage` (strip-down, reupholstery, raw materials/parts) | Probably the #1 friction filter for busy users (*"I don't want to do any work"*) while preserving DIY/salvage gems for refinishers and makers. Stored as the **named level string**; Jev `Score` `0..4` maps to names at the answer boundary, and distributions let zero-work users gate conservatively (`P(zero_work) >= 0.7`) so uncertain/blurry items never sneak in. |
| **`transportPhysicals`** *(extends existing `sizeClass`, `dimensionsCm`, `carryCrew`, `stairs`)* | `weightClass` (`under_10kg_light \| 10_25kg_medium \| 25_60kg_heavy \| over_60kg_very_heavy \| unknown`), `disassembles` (`already_disassembled \| yes_easy \| no_rigid \| unknown`), `fragility` (`rugged \| standard \| fragile_glass_ceramic \| unknown`) | Size alone misses half of transport reality: a 180lb marble table and a 25lb bookshelf can share `sizeClass: truck_required` yet require completely different vehicles, crews, and hauling quotes. |
| **`setupAndHiddenCost`** *(1)* | `plug_and_play`, `heavy_assembly`, `wall_mount_or_drill`, `hardwired_or_plumbed`, `needs_part_or_consumable`, `unknown` | Catches the "free puppy" trap (missing charger/ink/crib mattress) and renter deal-breakers (hardwired/plumbed fixtures); maps directly to **at-home handyman** & paid-complement pairings. |
| **`handoffSetting`** *(expands `pickupStyle` — same field the `FulfillmentPort` contract reads)* | `curb_fcfs`, `porch_held_contactless`, `driveway_or_garage`, `inside_home_entry`, `public_meetup`, `unknown` | Separates empty-sidewalk race risk (`curb_fcfs`) and solo personal-safety comfort (`inside_home_entry` vs contactless porch/public handoff). Schedule rigidity is *not* here — `mustGoByAt`/`urgency` already carry it. |
| **`takeAllRequired`** *(boolean `Noul` + Tier-0 regex)* | `true \| false` | Flags *"must take entire lot/pile, won't separate"* posts where a recipient inherits disposal friction for unwanted extras. |
| **`environmentExposure`** *(1)* | `pet_smoke_free_stated`, `unknown`, `pets_present`, `smoke_or_odor`, `outdoor_or_damp_stored` | Hard veto for allergy/asthma/baby households; `"pet-free, smoke-free"` is a high-trust positive signal. |

**Zero-model derived friction signals (computed deterministically in code from existing fields + Pass-A regex — no extra model questions):** *Landed 2026-12-10 — `deriveFrictionSignals` in `domains/judge/service.ts` lands them free-form under `structuredAttributesJson.frictionSignals`.*
- **`exitDifficulty` (white-elephant risk):** derived from `(weightClass, sizeClass, itemType)` — upright pianos, massive sectionals, mattresses, and heavy gym machines carry a $150–$400 re-disposal trap if they're a dud, so policy automatically raises the evidence/confidence floor before alerting.
- **`fitCriticality`:** derived from `itemType` + presence of `dimensionsCm`/size specs — flags missing measurements on large furniture, bikes, or appliances before the user drives across town.
- **`loadingAccess`:** Pass-A regex hints (`driveway`, `garage`, `alley`, `loading_dock`, `freight_elevator` vs `street_parking`, `narrow_stairs`) for dense city loading friction.

### Layer B — Open Descriptors (`vibeTags[]` + `visualSummary` — **emergent, LLM-reranker gold**)
Produced once at ingest by a cheap vision/chat model reading `model.jpg` + text (Plan 17 §1's permanent producer role):
- **`vibeTags: string[]` (3–6 concise `snake_case` descriptors):** Specific design movements, craft details, makers, and moods outside the closed spine (`tapered_legs`, `recessed_brass_pulls`, `dieter_rams`, `boucle`, `terrazzo`, `mushroom_lamp`, `chrome_cantilever`, `live_edge`, `wabi_sabi`, `cast_iron`).
  - *Anti-fragmentation prompt trick:* Provide a small versioned **preferred descriptor bank** (~40–60 recurring terms in policy config) with the rule *"prefer terms from this bank when they fit; invent a new concise `snake_case` tag whenever a salient visual/craft detail isn't covered."* Keeps ~80% of open tags clean while preserving 100% open-ended emergence.
- **`visualSummary: string` (~15–20 words):** Factual visual description of `model.jpg` (*"Tall matte-black steel arc floor lamp with brushed chrome stem; clean, no dents."*). Gives the **Agent Harness** visual eyes over 60 local listings in ~1,200 tokens without sending 60 images on every chat turn.

### Emergent Taxonomy Flywheel (Open → Closed)
Periodically run a SQL `GROUP BY` on `attrs->'vibeTags'` across real city listings and user claims — and/or run TypeSafe's `autoresearch_feature_discovery` loop (§4). Emergent descriptors that repeatedly predict user claims graduate into the versioned Closed Spine through Plan 13's policy lifecycle.

---

## 4. Verified Jev vs. Chat/Vision LLM Division of Labor (`docs.typesafe.ai/cookbooks`)

Do **not** push Jev (`typesafe-ai/jev-1.14.0`) into generating text, inventing open tags, or performing slow relational reasoning (*"analyze and find a modern contrast"*). TypeSafe's own benchmarked cookbooks define the exact division of labor:

| Job | Owner | Backing TypeSafe Cookbook & Measured Evidence |
|---|---|---|
| Write `visualSummary` + open `vibeTags[]` from `model.jpg` + text | **Cheap Vision/Chat LLM** | `sde_cascade`, `pre_parsed_value_extraction` (LLM proposes open structure/candidates; Jev verifies/picks) |
| Score closed countable taste spine (`aestheticStyle`, `craftTier`, `cleanability`, `renovationEffort`, etc.) | **Jev** (1 parallel batched call of `Choice`/`Score`/`Noul`) | `parallel_questions` (batching 13 questions into 1 call is **12.2× cheaper & 11.8× faster**, zero accuracy drop); `hierarchical_classification` |
| Evolve which countable tags/questions actually predict user claims | **LLM proposes questions → Jev scores rows → eval keeps winners** | `autoresearch_feature_discovery` (held-out RMSE `0.456` vs `0.492` single Jev score vs `0.703` raw-text CatBoost) |
| Progressive disclosure when local active inventory > ~60 items | **Jev** skims compact 1-liners → hands top 15–20 to Chat LLM | `skill_suggestion` (cut wrong agent picks **15.7% → 7.9%** and false triggers **14.0% → 5.2%**); `infinite_cardinality_choice` (**78% Top-1 vs 33%** embedding search; 48/48 when top prob ≥ 0.8); `rerank_typesafe` (Top-1 **5% → 30%**, Top-10 **38% → 65%**) |
| Gate whether a `/chat` turn revealed a lasting taste/physics fact | **Jev** (`Noul` gate) → triggers profile extraction/update | `basic_memory` (routing accuracy **3/6 → 6/6** using one `Noul` remember-gate per message) |
| Relational reranking (*"what's good today?"*, *"modern contrast to mid-century"*) + personalized receipts | **Hoardr Agent Harness (Chat LLM)** | Explicitly outside Jev's scope (*Primitives*: slow reasoning belongs to the chat LLM) |

*(Multi-label note: for multi-tag closed attributes, prefer **one batched request of parallel `Noul`s** over `cart_from_primitives`'s sequential shrinking-`Choice` loop for lower latency and cost.)*

---

## 4a. The Cascade Pattern (`cookbooks/sde_cascade`) — How Jev + Luna Compose

The §8 "producer pass + cascade A" item is TypeSafe's measured SDE cascade. Concrete mechanics and numbers (`jev-1.14.0`, 2026-11-05, 1,000 NATURAL PLAN scheduling tasks):

**The three rungs.**

| Rung | Model | Job | Cost |
|---|---|---|---|
| 0 — producer | `gpt-6-luna` | Answers the task with JSON matching a schema | $0.16/1K tasks |
| verifier | `jev-1.14.0` | One `Noul` per *rule the answer must follow*, in one batched call | **$0.04/1K tasks** |
| 1 — reasoner | `gpt-6.1-sol` `reasoning_effort=high` | Re-answers only flagged tasks | $1.89/1K tasks |

**Measured payoff.** Luna alone: 92.6% correct. Sol-high alone: 98.1% at 12× the cost. Escalating only flagged tasks: **2.7% escalation → 94.9% @ $0.26 · 13% → 96.5% @ $0.49 · 54% → 98.1% @ $1.31.** Past ~64% escalation, more spend buys nothing. The threshold *is* the cost/quality dial — pick it from a labeled sweep, not intuition.

**The design rules that make it work:**

1. **Decompose the check — one `Noul` per rule, never "is this right?"** The cookbook asks six independent rule questions (`busy_conflict`, `outside_hours`, `breaks_preference`, `not_earliest`, `wrong_length`, `no_single_time`). A fired flag *names which rule broke* and each question can be reworded/re-thresholded alone. A single "is this correct?" score can't say what went wrong.
2. **Frame nouls so `true` = rule broken.** The escalate direction is the measurable one — `P(broken) > T` fires.
3. **`max`-aggregate, never mean.** Any single rule firing escalates; averaging would let one confident red flag drown in five quiet ones.
4. **Strict-parse, and let the parse failure escalate too.** The answer is parsed as-is against JSON Schema — no regex fishing a substring out of a malformed reply. A reply that fails the schema is itself signal; escalation is the safe direction.
5. **Do NOT use structured outputs for the producer.** Forced valid JSON *hides* the rare schema-breaking answer — 72 of luna's 74 wrong answers passed the schema check; only Jev's semantic rules could see them.
6. **The verifier must cost ≪ the reasoner.** Jev checks at $0.04/1K vs sol at $1.89/1K is a ~47× gap — that's what makes the cascade profitable at all.
7. **Jev never sees a correct answer.** State = `{task, cheap_answer}` — the verifier judges the answer against the task, not against a hidden key.
8. **The cascade only pays when the cheap model is mostly right and its mistakes break checkable rules.** Luna at 92.6% fits; a 50% producer would escalate constantly and save nothing.

**Applied to Hoardr's ingest — the producer/cascade shape §8 queues:**

```
model.jpg + listing text
        │
        ▼  rung 0 — cheap vision producer (luna-class, or vision chat model)
  claims[]: vibeTags, visualSummary, "solid wood", "no damage", "single item"…
        │
        ▼  verifier — Jev, one Noul per claim, true = claim unsupported
  "does the photo/text actually support this claim?" → P(broken) per claim
        │
        ├── P ≤ T → claim lands in attrs/vibeTags (verified producer output)
        └── P > T → flagged → rung 1 reasoning model re-produces
                    ONLY the flagged claims (vaccination-card pattern)
```

Same discipline as the cookbook: per-claim nouls (not one "are the tags good?" score), `max`-aggregate per claim, honest drop-or-escalate, and the producer emits *claims* Jev can check — never the closed spine itself, which Jev already measures directly. The chat model's output always re-enters through the measured path; **Jev is the verifier, not the thing escaped.**

---

## 5. User Representation: `UserTasteDocument`

The demand-side twin of Plan 15's `HoardrListing` — persisted per account in `taste_profiles`:

1. **Personal Physics & Hard Boundaries (`physics_jsonb` — structured, deterministic, want-overridable):**
   - **Pickup effort:** home/work anchor(s) + default radius, `vehicle` (`walk | bike | compact_car | suv | truck`), `carry_crew` (`solo | partner | helpers`), `stairs_tolerance` (`none | few_flights | any`), `pickup_schedule` (`wfh_flexible | evenings_weekends | weekends_only`).
   - **Sanitization floor:** `min_cleanability` (`wipe_or_dishwasher | machine_washable | spot_or_steam_clean | any`) — hard-gates mattresses/unwashable items deterministically in SQL.
   - **Work tolerance:** `max_renovation_effort` (`zero_work | light_prep | cosmetic_refresh | functional_repair | any`) — lets *"no work"* users see only turnkey gems while DIYers/tinkerers see refinishable/repairable finds.
   - **Explicit hard vetoes:** closed spine keys (e.g. `["craftTier:budget_flatpack"]`).
2. **The Countable Taste Ledger (`tag_weights_jsonb` — exact `dimension:value` accounting):**
   - Keys every closed-spine tag (`aestheticStyle:mid_century`, `material:solid_wood`, `colorPalette:warm_wood`, `craftTier:solid_craft`, `silhouette:sleek_low_profile`, `brand:herman_miller`, `subcategory:chair`) with `{ pos, neg, lastSeenAt, exemplarListingIds }`.
   - **Disambiguated pass routing:**
     - `pass(reason: "not_my_style")` → increments `neg` on style/silhouette/finish/craft tags (never poisons the coarse category!).
     - `pass(reason: "too_far_or_heavy")` → tightens `physics` pickup friction (never poisons style tags!).
     - `pass(reason: "bad_condition")` → tightens `max_renovation_effort` / `min_cleanability` / condition floor.
     - `pass(reason: "already_have")` → updates Hoard saturation.
3. **Inspectable Natural-Language Taste Constitution (`constitution_jsonb` — human + agent steerable):**
   - Synthesized from recent outcomes' open `vibeTags[]` + `visualSummary` AND directly editable by the user, `/chat` agent, or external MCP agents (`aesthetics_and_craft`, `life_context`, `anti_tastes`, `owned_pieces_note`, with per-field provenance so auto-synthesis never clobbers explicit user edits).
4. **Living Intent & Hoard State:**
   - Active `wants`, project bundles (`"living room"`, `"nursery"`), and claimed/owned pieces (so the Agent Harness can pair and contrast against what the user actually owns).

---

## 6. Two-Mode Match Engine (MVP vs. Post-MVP Boundary)

| In MVP (builds on existing Postgres + R2 + AI Gateway + WorkflowAgent) | Post-MVP (defer until usage demands it) |
|---|---|
| Countable closed-spine taste tags + open `vibeTags[]` + 15-word `visualSummary` from `model.jpg` | Multimodal `gemini-embedding-2` / SigLIP visual centroids ("upload a photo of my room") |
| `taste_profiles` = Physics + `dimension:value` Taste Ledger + short steerable Constitution | Stage-2 Jev per-pair cross-scoring on every ingested listing (add only if proactive push precision plateaus) |
| **Mode A (Proactive Alerts):** SQL hard gate + Want fit + Countable Ledger overlap + Physics friction + log-scaled Value Surprise | Automated daily LLM digest cron per user |
| **Mode B (Agent Harness Reranker):** `browse_local_inventory` (tagged cards + `visualSummary`), `get_taste_profile`, `update_taste_profile`, `record_match_feedback` in `/chat` + MCP | Jev `basic_memory` background gate + `skill_suggestion` progressive disclosure (turn on once a city exceeds ~60–100 active listings/day) |
| Persona-divergent + conversational curation eval set | Multi-item curb-pile `Box` extraction, collaborative filtering |

---

## 6a. Handoff to the Separated Fulfillment Engine (`docs/FULFILLMENT_ENGINE.md`)

Physical execution — curb vs. indoor pickup, giver-offered delivery (`$100`), third-party van haulers, **at-home handymen** (assembly, mounting/install, on-site repair/touch-up), upholstery/dry cleaning, direction-aware PII disclosure, and fake-delivery-fee anti-scam rules — lives in its own dedicated engine: **`docs/FULFILLMENT_ENGINE.md`**.

The Taste & Match Engine never hardcodes logistics routing or service pricing; it calls a thin **`FulfillmentPort`** (`estimateBestPlan` in Mode A; `listPlans` in Mode B `/chat` + MCP) and combines `TastePull` with the returned `{ feasible, userEffortScore, totalFeeCents, summary }`. In MVP, `FulfillmentPort` is a ~50-line deterministic self-pickup + giver-delivery estimator; post-MVP plugs in third-party services and multi-leg `claims.settlement_id` escrow with zero changes to the Taste Ledger.

---

## 7. Concrete End-to-End Flow (Example: Maya in SF)

**Maya** lives in SF Mission, drives a **Honda Fit (`compact_car`)**, carries solo, avoids multi-flight walkups, vetoes used mattresses, and already owns a **mid-century walnut credenza**.

1. **Ingest & Tagging (once per city, ~$0.03/day total):** 94 SF listings scraped → Tier-0 vetoes kill 38 at $0 (write-pass records facts, never gates) → **Jev battery** (judgment nouls/choices/scores over `listingState` + untrusted text; `model.jpg` image slice pending) produces eligible listings each carrying closed spine enums + open `vibeTags[]` + 15-word `visualSummary` in `listings.attrs`.
2. **Cold-Start Pile (0 friction):** Maya taps 4 photos (walnut side table, teak chair, ceramic pour-over, minimalist steel stool) and skips a bulky microfiber sofa + IKEA Lack table. Mobile logs `{ listingId, shownListingIds }` and flushes on signup → server initializes Maya's **Taste Ledger** (`aestheticStyle:mid_century +4`, `material:solid_wood +4`, `craftTier:solid_craft +5`, `silhouette:sleek_low_profile +4`, `aestheticStyle:minimalist +2`).
3. **Mode A — Proactive Alert (`$0` LLM, `<15ms`):** Maya declares `"living room lamp or side table"` (SF Mission, 5 mi). SQL filters out `cleanability: hard_to_sanitize` (mattresses/unwashable items) and out-of-radius → deterministic scorer boosts a matte-black steel arc lamp (`car_fit`, `porch_held_contactless`, `wipe_or_dishwasher`, `zero_work`, `solid_craft`, `minimalist`, `$180` comp → **0.88**) and walnut side table (**0.84**), while suppressing a `$15` IKEA Lack table (`budget_flatpack` → **0.51**). Receipt: **"94 scanned · 2 worth your time."**
4. **Reasoned Pass:** Maya passes a `$600` teak dining table with `reason: "too_far_or_heavy"` → tightens `truck_required` physics penalty **without** hurting `mid_century` or `solid_wood`. Passing a Victorian mirror with `reason: "not_my_style"` adds negative weight only to `antique_ornate` / `ornate_detailed`.
5. **Mode B — Agent Harness Reranker (~2s, ~$0.002):** Maya asks in `/chat` (or Claude MCP): *"What's good today? Especially anything that pairs with my mid-century walnut credenza and creates a modern contrast."*
   - Agent calls `get_taste_profile()` + `browse_local_inventory({ sinceHours: 24, maxSizeClass: "car_fit", maxDistanceKm: 10, limit: 60 })` → receives **36 compact cards (~2.2K tokens total)**.
   - LLM reasons relationally over contrast (`black_charcoal`, `chrome_steel`, `white_cream`, `clear_glass`, `minimalist`, `industrial`, `vibeTags`, `visualSummary`), returning the matte-black steel arc lamp, a matte-white sculptural ceramic planter, and a clear bent-glass coffee table with tailored explanations.
   - Maya replies *"Grabbing #1! Also never show me glossy IKEA or anything that needs work"* → agent calls `update_taste_profile` (`hard_vetoes += craftTier:budget_flatpack`, `max_renovation_effort = zero_work`, `min_cleanability = wipe_or_dishwasher`) — instantly updating both future alerts and future chats.

---

## 8. Low-Hanging Fruit Status

### Landed (2026-12-07)
- [x] **Pile `listingId` + `shownListingIds` capture** (`apps/api/src/routes/supply.ts`, `apps/mobile/src/lib/taste-signals.*`, `auth-item-pile.tsx`).
- [x] **Optional pass `reason`** on `pass-match` and `record-match-outcome` (`apps/api/src/routes/demand.ts`, `apps/mobile/src/lib/api.ts`), persisted in outbox + `outcome_events`.
- [x] **Model-ready JPEG rendition (`model.jpg`)** in `processListingImage` (`apps/api/src/realtime/image-processor.ts`, `external-images.ts`, `supply.ts`), max 768px, excluded from UI `photoResponse`.
- [x] **Scoring math fixes in `worth.ts`** — log-scaled free-item `valueScore` + monotonic lexical/semantic blend.
- [x] **Removed hard SQL WHERE gate on raw `listings.category`** in `match-search.ts`.
- [x] **Companion-noul determinability gates + beam descent** (2026-12-08) — per `primitives/choice` + `patterns/companion-noul`, catch-all `unknown`/`miscellaneous`/`unclear` options stripped from model criteria (they competed with real options for probability mass); each gated choice now sits behind a `*_determinable`/`item_identifiable` noul that owns the honest catch-all verdict. Canonical→subcategory descent is beam search per `cookbooks/hierarchical_classification`: near-tie branches (`p ≥ 0.4·top` and `p ≥ 0.15`, max 3) get subtype questions in one parallel call, winner by geometric-mean path probability. `photo_item_present` now gates `photo_item_kind`. Follow-ups in the same pass: `carry_crew` left the battery — derived, not asked (`deriveCarryCrew` from weight+size; stated crew is literal text owned by the deterministic tier's `inferCarryCrew`); `photo_item_count`/`photo_count_determinable` now drive a pixel-side `quantityShape` override (one → `single_item`, several → `lot`); the subtype call's usage aggregates into the battery receipt (docs/METERING.md §3).

### The live queue (replaces plan-file tracking — update this list, not a plan)

**Judge battery state (2026-12-10):** `JevJudgeModelPort` is the only Tier-1 renderer (`packages/core/src/ports/llm/jev-judge-model.ts`) — the Gemini chat battery was removed outright, not through the policy-shadow path. `runRawBattery`/`mapAnswers` are exported for live replay; `catalog-review.ts --anatomy` runs the full pipeline live per listing (fresh gates → raw battery → merged answers → fresh verdict vs stored receipt) and renders every question granularly. Composite confidence `mean(worth, actionable, evidence) × (1−scam)` is a v1 guess — **on real listings it measures ~0.30–0.42 vs `minKeeperConfidence: 0.68`, so every judged listing currently parks at `needs_review` and no `catalog_projection`/`attrs` get written.** Calibration is the blocker for the whole match engine.

#### The battery — target design (one `decide()` call, three consumers)

All ~80–95 questions are asked against the same state in one parallel call (per `parallel_questions`: 13-in-1 = 12.2× cheaper, zero accuracy drop — the shape is designed for this). The three layers separate only in **who consumes the answers** — integrity is universal, taste is per-user:

| Layer | Questions | Consumer |
|---|---|---|
| Judgment (~8) | integrity nouls (`scam_or_commercial`, `offers_live_animal`), signal nouls (wire_transfer, shipping_fee), `item_condition` Score, hierarchical `canonicalCategory`→`subcategory`, **everyday friction** (`cleanability` 0–3, `renovation_effort` 0–4) | `decideJudgeVerdict` — the only answers that vote on admission. Removed 2026-12-10: `worth_alerting` (desirability is per-user → `docs/NOTIFICATION_ENGINE.md`), hazard nouls (uninformative at ~0.04 — friction triad covers everyday risk), `actionable` (`location_known` + deterministic `pickupStyle` already own logistics), `evidence_sufficient` (meta-question → derived from per-answer `confidence`), `scam_contact_off_platform` (non-discriminating — all Craigslist contact is off-platform), `junk_*` (verdicts are friction-domain coordinates — item_condition level 0 + renovation_effort saturation, and "no usable item" is item_kind=miscellaneous), `value_band` (Jev cant appraise free stuff from text — 0/0 sentinel defers to the deterministic inferValue keyword range); `scam_shipping_fee` criteria now discriminate *who chooses the money path* — poster-designated payment = bait, taker-arranged logistics = fair |
| Objective spine (8 live) | `sizeClass`, `dimensionsCm`, `material`, `quantityShape`, `carryCrew`, `weightClass`, `cleanability`, `renovationEffort` — `pickupStyle`/`urgency`/`stairs`/`eraStyle`/`completeness` pruned 2026-12-10, dormant pending a producer pass | `listings.attrs` → physics/feasibility + catalog |
| Taste spine (~50, §3 Layer A) | multi-label dims = **one Noul per vocab option** (`aestheticStyle` 15, `colorPalette` 12, `surfaceFinish` 10, `roomContext` 10) · singles as Choices (`craftTier`, `silhouette`, `handoffSetting`, `setupAndHiddenCost`, `environmentExposure`) · ordinals as Scores name-mapped at the boundary (`cleanability` 0–3, `renovationEffort` 0–4) · `weightClass`/`disassembles`/`fragility`/`takeAllRequired` | `listings.attrs` → Taste Ledger + match scoring. Never feeds the verdict — a `budget_flatpack` veto is the *user's* filter, not the gate's |

#### Image slice (`model.jpg` file part, `filename:"photo"` — item-axis only)

Integrity questions stay text-only (the text-claims-vs-pixel-evidence split is the ablation's proven win). The image battery: `photo_item_present` (Noul — the presence gate; a Box has no "not found"), `photo_item_count` (`none|one|several|unclear` — pile detection), `photo_item_kind` (canonical Choice — pixel answer wins over text for itemType), `photo_item_condition` (Score 0–4 — pixel wins over text score), `photo_retail_capture` (**Noul — landed 2026-12-15** — photo-provenance check: "the photos appear to be screenshots or reused catalog/stock photos from a retail/marketplace listing" — baked-in UI text, studio backdrop, clipboard/logo overlay; a new-in-box item photographed in its packaging still counts as the poster's photo. A true vote suppresses the `photo_item_condition` pixel override so catalog pixels can't fake pristine condition; raw p → `evidence.photoRetailCapture`), `photo_primary_item` (**Box** — one box per target, answer carries `confidence`). Built in the port; Box is dreamer-tier and blocked **client-side only** by the gateway adapter (`supportedQuestionTypes` + response schema without a box variant) → worksheet-side raw POST to the same gateway `/decision-model` endpoint. The `typesafe` SDK is **deliberately not added** — it needs a direct `TYPESAFE_API_KEY` and would bypass the gateway's metering/cost accounting (`estimateCostMicros` is a load-bearing receipt field).

#### Weak-question detection → remedies (the calibration instrument)

Per-question health signals, flagged in the anatomy worksheet: `refusal` · Noul `|p−0.5|` in the dead zone · flat Choice/Score distributions · Box confidence below threshold. Remedy order, cheapest first: **structured rubrics** (JSON instructions/criteria per `primitives/advanced` — sharpen option boundaries for free) → **cascade B re-ask** (reasoning-model assessor writes evidence *claims* into state; Jev re-answers only flagged questions — the chat model never produces a probability) → rewrite/drop the question. Per `cookbooks/sde_cascade`: **Jev is the verifier, not the thing escaped** — measured probability decides when expensive inference is warranted, and its output always re-enters through the measured path.

#### Queue order

- [x] **LLM-review escalation lane (landed 2026-12-10, v1):** JEV's primary role is producing rich listing metadata for the match engine, not gatekeeping. `needs_review` **stays** as a verdict but is reinterpreted: it is not a human review queue — it is the input queue for **automated LLM escalation** (the §4a cascade, rung 1). Design: borderline verdicts (low confidence, model-flagged concerns, weak evidence, barter-holds) are re-judged by a reasoner-class model with richer state in a sweep-driven pass; the escalation writes a fresh terminal verdict (`keeper`/`reject`) under the same policy. Items even the reasoner cannot confidently judge need a defined terminal rule — lean: admit with metadata flags, per-profile UX interprets (consistent with the permissive 0.25 `minKeeperConfidence` floor, already seeded). Open design points when executing: escalation model choice + cost budget share, sweep cadence, terminal rule for unresolvable items, whether escalation re-uses `judgeListingUnderPolicy` with a reasoner-tier port or gets its own battery. Hard vetoes (injection, deterministic scam, payment-required, no-photo, age) never escalate — they are deterministic facts, not uncertainty.
  - *v1 answers to the open design points:* `ReasonerJudgeModelPort` (`ports/llm/escalation-model.ts`) implements `JudgeModelPort` — the reasoner re-answers the **same** `Tier1BatteryAnswers` schema via `generateObject` with the JEV raw distributions + failed gates as prior evidence (`Tier1BatteryInput.escalation`); one schema across the cascade, `decideJudgeVerdict` still owns the outcome. Model defaults to `anthropic/claude-haiku-5.5` (`JUDGE_ESCALATION_MODEL` env), metered through `estimateCostMicros` on the receipt. The rescue sweep routes by due reason: `photo_evidence_changed`/`gateway_recovery` → recompute the JEV battery (new evidence); `rescue_interval_elapsed` on a completed battery → escalate with the prior `jevRaw` + failed gates (a self-consistent model would just re-answer identically). Terminal rule: uncertainty-only surviving holds (`model_confirmation`/`model_finds_evidence_sufficient`/`model_strictness`) admit with flags; concern-class holds stay held, marked `escalated: true` so the sweep never re-queues them. `unknownsToAskGiver[]` lands on `structuredAttributesJson` for the recipient/giver UX. Escalated verdicts are excluded from the rescue pool in SQL.
- [x] **Image-text coherence verification (landed 2026-12-10, deterministic v1):** flag potential reject when the description misrepresents what the photos actually show. The image battery already answers `photo_item_kind`/`photo_item_condition` independently of text — the cheap v1 is a deterministic merge-layer comparison: text-derived itemType vs pixel-derived kind diverging with confidence → `imageTextMismatch` flag on the verdict metadata (reject-worthy when gross, e.g. text claims furniture, pixels show a bare room or a different category entirely). Richer v2: a dedicated noul asked against combined text+image state — "do the photos contradict the written description?" Either way the mismatch is a metadata flag first, a gate consequence only when confident.
  - *v1 shape:* `mapAnswers` compares the two canonical-category reads — both sides must commit confidently (presence-gated pixel pick + identifiable-gated text pick, both clearing the picked-probability floor) and disagree on the canonical branch → `imageTextMismatch` feeds a new `image_text_mismatch` hold gate in `decideJudgeVerdict`. Uncertain either side → no flag, honest.
- [x] **Anatomy flag markers + box probe** — dead-zone/refusal/flat-dist markers live in the worksheet `questionFlag` row; box probe **proven 2026-12-10**: `scripts/lane/box-probe.ts` raw-POSTs a `box` question to the gateway `/decision-model` endpoint (the SDK adapter blocks it client-side only) — gateway returned a real box `{top 0.03, bottom 0.96, left 0.01, right 0.88}` + `providerMetadata.typesafe.confidence` (200, `gen_01M9CD576CJK46RVN1DAFTMTN4`). `photo_primary_item` is reachable via raw POST when a caller wants it.
- [x] **Concurrent ingest batteries + short write tx (runtime fix, no workflow):** `supply.ts` judged up to 50 ingested listings *sequentially* inside one long `runDomainCommand` transaction — ~1 min of serialized `decide()` calls holding a pooled connection. Now: `supply.ingestExternalListings` commits ingest + photo attach, batteries fan out at bounded concurrency (4) outside any tx via `precomputeIngestBatteries` (cost-cap + tier-0 pre-checked, honest degraded markers on throw), and a second short tx `supply.judgeIngestedListings` applies verdicts + projections + want-matching through the `precomputedTier1` seam on `judgeListing`. ✅ landed.
- [x] **Unjudged-listing sweep (failure hole):** a `decide()` throw mid-request parked a listing with no verdict and no retry. `executeUnjudgedListingSweep` (`/v1/judge/internal/unjudged-sweep`, also riding the hourly `regression-backcheck` pass next to rescue/world-drift/shadow) re-judges ACTIVE listings with no verdict under the promoted policy past a 15-min grace window, cost-breaker aware. This is the retry story while judging stays in-request. ✅ landed.
- [ ] **Batched durable judging — rides with producer/cascade, not before:** judging stays synchronous in-request while the battery is one atomic call (Jev is fast; first-party posters get instant verdicts). When the producer→verify→cascade pipeline lands it becomes multi-stage and wants durable steps — the shape is **one workflow run per ingest call** (~50 listings, per-listing retry inside the run), never per-listing (BUILD_PLAN: "never 1 Workflow per raw scraped listing" — `$0.02/1K` events). First-party posts stay synchronous.
- [ ] **Calibration floor (THE blocker):** label ~100 listings through `catalog-review.ts` → per-question accuracy/Brier → tune the derived-evidence composite (`mean spine confidence × (1−scam)`) → set `minKeeperConfidence` from evidence. Until then: Jev runs and verdicts stay `needs_review`/`reject` — though `attrs` DO land now (structured verdict attrs + the desire-sweep mirror; only the `keeper` promotion is gated). *Tooling landed 2026-12-10:* `scripts/evals/question-health.ts` dumps a per-question flag dossier (listing text + question spec + full distribution) — `--stored` reads persisted `jevRaw` at $0 once receipts carry it, `--live` re-runs fresh; the anatomy worksheet's top-of-page Question-health rollup tallies the same flags across a run.
- [x] **Image slice promotion** — backfill: `scripts/lane/backfill-model-variants.ts` (dry-run default, `--apply` writes) re-encodes each pre-2026-12-07 photo's `full`/`card` variant through `modelVariantFromImageBytes` and writes `model.jpg` into `variants_json`. **Verified on real dev listings 2026-12-10** (`jev-battery-smoke.ts --dev`, now feeds `model.jpg` bytes + prints the photo axis): pixel answers measurably steer outputs — "Claw foot tub" flipped `materials.fixtures`→`home_goods.decor` on pixel vote (conf 0.87) with condition dropping fair→poor (1.27/4) and `imageTextMismatch` firing; pixel kind hit conf ≥0.93 on all three samples.
- [~] **Full Layer-A expansion (12 dims landed 2026-12-10):** the taste-spine vocabulary from §3's table is now a rubriced battery — `TIER1_JEV_TASTE_QUESTIONS` (12 dims + companion determinable nouls + `take_all_required`), visual dims image-delegated (style/color/silhouette read pixels), stated dims text-side (handoff/exposure). Measured values land under `structuredAttributesJson.tasteSpine` — free-form while the draft enums validate on real listings (verified: leather sofas → `modern_contemporary black_charcoal leather_patina sleek_low_profile living_room`). Remaining: **contract PR** promoting validated dims to `CatalogProjectionAttributesSchema` + growing toward the ~50-question count as emergent `vibeTags` graduate into closed enums.
- [x] **Producer pass + cascade A (rungs 0–2 landed 2026-12-10):** `ports/llm/listing-producer.ts` — `google/gemini-2.5-flash` reads `model.jpg` + text and emits `vibeTags[]`/`visualSummary`/atomic `claims[]` as raw-text JSON (no structured outputs — cookbook point 5); `JevJudgeModelPort.verifyClaims` re-measures every claim AND tag with a per-claim noul over the image state; only P≥0.7 vocabulary lands in `structuredAttributesJson.layerB` (verified/dropped/refused honestly separated). **Rung 2:** `reproduceLayerBClaims` feeds flagged claims + their raw Jev verdicts back to the producer — revisions land under `claimsReproduced` (labeled, never merged into `claimsVerified`); indefensible claims return empty. Verified live: water heater — "clean, good condition" (0.42) re-produced as "minor surface wear" + observable label facts; stucco's "bags appear new" (0.67) honestly re-produced nothing. Producer runs only on non-reject completed batteries, cost-breaker aware, folded into `modelCostMicros`. Remaining: **contract PR** to land `vibeTags`/`visualSummary` in `CatalogProjectionAttributesSchema` (currently free-form under `layerB`).
- [x] **`photo_retail_capture` image noul (landed 2026-12-15):** stock/catalog screenshot detection — variant-evaluated first (`scripts/evals/variants/photo-retail-capture.json`, 18-listing run: retail captures ≥0.67, real photos ≤0.10), then promoted into `TIER1_JEV_IMAGE_QUESTIONS`. Consumers: `mapAnswers` suppresses the `photo_item_condition` pixel override on a true vote (catalog pixels can't inflate `conditionGrade`; also closes `wearUndisclosed` on stock photos since pixel read is inert), emits `evidence.photoRetailCapture` raw p + `retail photo P` in notes; the desire sweep reconciles the Curator's `stock_photo_only` flag — p ≥ 0.8 adds a missed flag, p < 0.5 vetoes a false flag (Sole elliptical was a live Curator false-positive Jev caught), 0.5–0.8 keeps Curator's call. Mutates the profile before mirroring so `desire_profile`/`attrs` stay consistent. Soft-demote only, never a reject — "brand new" listings legitimately use retail screenshots. Verified live: headboard listing `lst_c9408cac` scored 0.97, pixel condition 3.43/4 suppressed, `like_new` derived from text instead. Existing verdicts need a recompute to backfill `photoRetailCapture`.
- [x] **Audit-and-flag review queue (landed 2026-12-15; spec: `plans/22-listing-audit-flags.md`):** founder/dev flag on listings whose classification looks wrong, persisting to a review queue instead of being lost in the feed. Verified live on dev: flag → queue → resolve re-judged with `recompute: true` (`replayed: false`), `projectionChanged: true`, `diffSummary` naming both policy versions. Founder dev account bumped `trust_tier` 0→5 (gate was unreachable otherwise). Scar: `services.client.sql.json()` Parameter serialization threw `ERR_INVALID_ARG_TYPE` inside a route handler on the API's live connection, though an isolated probe on the same URL passed — likely a cold-connection type-map race after Neon scale-to-zero resume, unconfirmed. Repo convention: pass jsonb as `JSON.stringify(x)::jsonb` (string param + cast), never `sql.json()` Parameters; all five call sites (flag insert/resolve, listing_drafts insert/corrections) now use it. Remaining plan detail: `listing_flags` table inside `schema/judge.ts` (flagger principal, reason enum `wrong_category|missing_canonical|needs_audit|other`, note, frozen snapshot jsonb of raw category + `catalog_projection` + verdict + `policyVersionId` **at flag time**, status `open|resolved|dismissed`); endpoints POST `/v1/supply/listings/:id/flag` (in `supply.ts`) + GET/POST `/v1/judge/listing-flags` (in `judge.ts`), gated `trustTier ≥ 4`; resolve re-judges the listing under current promoted policy and records whether the new verdict/projection differs from the snapshot — **that diff is calibration evidence and feeds the labeled-corpus floor above**. Dev-gated UI: flag affordance inside the dev listing inspector card (`ListingDetailPage`/`ListingInspector`, `__DEV__` only — the server's trustTier gate is the security boundary, no client tier plumbing). Headless consumer: `scripts/lane/flag-queue.ts` (script-lane conventions, dev-default). Everything lands in existing files → zero frozen-barrel edits; `pnpm db:push:dev` is the one human step. Motivating bug: `lst_cc66cc4a…` "2006 Triumph Speed Triple" — raw `baby-kids` (regex hit "the bike") + canonical `outdoor.bike` (no motorcycle bucket), fixed by hand; unrepeatable without this machinery.
- [ ] **Jev-native match scorer** (`docs/NOTIFICATION_ENGINE.md` §3 — `demos/airbnb-listing-search` is the reference): keepers → one `decide()` per user scoring each against a taste brief rendered from `UserTasteDocument`. Measured per-user affinity covering what closed vocab can't; sits next to the deterministic ledger scorer (always-on cheap rung). Owned by the Notification Engine, not the judge.
- [ ] **M-e5** conversational curation eval; **M-e6** alert→claim north-star.
- [ ] **`decideJudgeVerdict` routing on raw probabilities** — per-question distribution thresholds in policy config instead of the mapped-boolean bridge (deferred; the mapping is honest meanwhile).
