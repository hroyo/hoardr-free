# Implementation Plan v2 — JEV Trim, `SupplyDesireProfile` & Batch Vision-LLM "Object of Desire" Engine

**Updated 2026-12-10 · Empirically validated v2.1 plan — LANDED (see status block below). Retained as the substrate & measurement evidence record for the Tier-1.5 desire pipeline; as-built truth is the code. Supersedes [`docs/archive/SERENDIPITY_DESIRE_PIPELINE_PLAN.md`](./SERENDIPITY_DESIRE_PIPELINE_PLAN.md).**

> **LANDED STATUS (2026-12-10, branch `feature/judge-catalog-m1`):** Phases 1–3 + 5 implemented and verified end-to-end against live dev infrastructure — the sweep route scored 2/2 live keepers in one batch (`$0.00138/item`, 4.5s latency, `google/gemini-2.5-flash`) with correct `desire_profile` writeback (strict-enum styles, `pickerHook`, `supplyModality`, contact-sheet `heroPhotoIndex` picks of 1 and 2 on multi-photo listings) and GIN-mirror attrs. Landed pieces: JEV trim + `cleanability`/`disassembles_stated` sharpening + `questionVariants.drop` image-slice fix (`packages/core/src/ports/llm/jev-judge-model.ts`); promoted attrs + desire mirror keys (`packages/contracts/src/domains/catalog.ts`); `SupplyDesireProfileSchema` v2.1 (`packages/contracts/src/domains/desire.ts`); `desire_profile`/`desire_scored_at`/`desire_escalated_at` columns + partial index (dev Neon, applied via lane-guarded push); `desireBatcher` role (`packages/core/src/ports/llm/models.ts`); single-pass batcher (`packages/core/src/ports/llm/desire-batcher.ts`); sweep helpers (`packages/core/src/domains/judge/desire-sweep.ts`); sharp contact sheets (`apps/api/src/realtime/desire-media.ts`); cron route `POST/GET /v1/judge/internal/desire-batch-sweep` with $0 re-mirror pass + cost breaker (`apps/api/src/routes/judge.ts`) registered at `*/5 * * * *` in `apps/api/vercel.json`; ingest-lane 1-by-1 layerB retired to client-lane-only (`packages/core/src/domains/judge/service.ts`); desire hydrated onto `browseLocalInventory` + `GET /v1/supply/listings` + `GET /v1/supply/public/listings/:id`; backfill driver `scripts/lane/backfill-desire-profiles.ts`. Verification: typecheck clean (core/contracts/api), 134/134 core unit tests pass (one layerB test updated to explicit `lane: "client"`), eslint clean on all touched files. Pre-existing unrelated breakage noted: `apps/api/src/agent-chat` test suites fail on deep `@hoardr/core/domains/{ledger,identity}/service` imports missing from core's package.json exports — committed state, untouched by this work. Remaining: Phase 4 (optional auto Tier-2 comps), client-side desire rendering + "Ask Hoardr" button. Also landed since this block was written: `listing_embeddings` desire-first re-embed — `desireEmbeddingText` is consumed by `desireEmbedContent` in `packages/core/src/domains/demand/service.ts` (both embedding writers: lazy `ensureCandidateEmbeddings` + write-path `ensureListingEmbedding`; `content_hash` arbitrates, `supplyModality`-validated profiles only); and zero-LLM editorial shelves (`deals`/`brands`/`fixers`/`weird` GIN lens filters in `match-search.ts` + client chip rail).

Every design decision in v2.1 is backed by **real live dev measurements** — zero paper guesses:
1. **411-listing live dev DB JEV audit** (21,327 measured answers from `judge_receipts.typed_answers_json -> jevRaw`, 0 refusals)
2. **24-listing live JEV variant A/Bs** (`serendipity-jev-trim` and `serendipity-jev-cleanability-disassembles`) covering the **Formative Five**, ambiguous edge cases, curb piles, and diverse live keepers
3. **24-listing live Batch LLM probes** — Thinking ON vs OFF (`desire-batch-probe-nothink-dev`) + **v2.1 Single-Pass 2×2 Contact-Sheet Benchmarks** head-to-head on `gemini-2.5-flash` (`artifacts/desire-v21-flash-dev.md`) vs `gemini-2.5-flash-lite` (`artifacts/desire-v21-flash-lite-dev.md`)

Companion docs:
- [`docs/SERENDIPITY_FEED_BRAINSTORM.md`](./SERENDIPITY_FEED_BRAINSTORM.md) — 9 browsing paradigms & codebase strength ranking
- [`docs/JEV_QUESTION_AUDIT.md`](../JEV_QUESTION_AUDIT.md) — prior battery health audit & pull-escalation design

---

## 0. Plain-English Overview ("The Loading Dock") & Real Measured Spend

| Tier | Nickname | Plain-English Job | Real Measured Cost / Latency |
|---|---|---|---|
| **Tier 0** | **The Bouncer** *(free code)* | *"Is this even a real, usable post?"* Dedupe, geo, photo presence, spam/injection guard, free curated brand dictionary. | **$0 · instant** |
| **Tier 1** | **The Inspector** *(JEV — trimmed + sharpened)* | *"What is this object, is it legit, and what's the friction?"* Checks scams, condition, functional split, material, size/weight, sharpened `cleanability`, handoff, hygiene, audience, room, setup cost, `curbAlert`, `infoGaps`, `stated_deadline_urgent`, `disassembles_stated`. **Keepers go live immediately.** | **`~$0.00038–$0.00041/listing` · instant** *(−13% spend, −43% flags vs stock JEV)* |
| **Curb Lane** | **Curb Announcement** *(`curbAlert=true`)* | Mystery curb piles (~1.1% of keepers). Photo strip IS the product — **excluded from Tier 1.5** *(empirically proven in §1)*. | **$0 extra** |
| **Tier 1.5** | **The Taste Curator** *(Single-Pass Vision Batch + 2×2 Contact Sheet)* | *"Why would a human WANT this — and what brand is it?"* Sees **12 keepers side-by-side** (up to **4 photos per listing stitched into one 768×768 labeled 2×2 JPEG** via `sharp` = same token cost as 1 photo!) on `gemini-2.5-flash` (`thinkingBudget: 0`). Extracts brand + model (code-grounded `$0` into `stated_in_text` vs `visible_in_photo`), `SupplyDesireProfile`, `heroPhotoIndex`, `supplyModality`, `qualityFlags`, `vibeTags`, `visualSummary`, `pickerHook`. **Replaces both 1-by-1 scraped `layerB` AND a separate Label Reader call!** | **`$0.00113/listing` · 20–25s / 12 items** *(or **`$0.00022/listing`** on `flash-lite` fallback)* |
| **Brand Backfill** *(standalone CLI only)* | **The Label Reader** *(optional text-only utility)* | Optional standalone utility on `gemini-2.5-flash-lite` (`thinkingBudget: 0`) if you ever want to parse titles+descriptions for brands only without Vision. Not needed in the steady-state sweep! | **`~$0.00005/listing`** |
| **Tier 2** *(optional auto)* | **The Specialist Appraiser** *(top ~10–15%)* | *"Zoom in on rare named goldmines."* Runs only on `brand_comp_check` flags if you want verified dollar comps on homepage cards. Optional for v0. | **`~$0.005/call` · ~$0.0005 amortized** |
| **Client-Side** *(separate UX)* | **Ask Hoardr** *(Scout button)* | *"Ask anything deep about this find."* Opens Scout pre-loaded with listing photos + Inspector facts + Curator profile for repair ROI, giver questions, car/room fit, ad-hoc appraisal. | **On-demand · user-triggered** |

> **Real Measured Total per Non-Curb Keeper (v0 without auto Tier 2):** `$0.00038` (trimmed JEV) + `$0.00113` (single-pass 2×2 Vision Taste Curator) = **`~$0.00151/keeper`** (~**$0.15/day for 100 local keepers** — **cheaper than today's ~$0.0016/keeper JEV + 1-by-1 `layerB`!**) while seeing up to 4 photos per listing and unlocking all 9 serendipity paradigms.

---

## 1. Live Empirical Test Results — What Passed, What Surprised Us & What Changed for v2

### A. 411-Listing Live Dev DB Audit (21,327 JEV Answers) + 24-Listing Live A/B

| Metric | 411-Listing DB Baseline | 24-Listing Baseline | 24-Listing `jev-trim` | **24-Listing `jev-cleanability-disassembles` (WINNER)** | Projected After Removing `photo_quality` in Code |
|---|---|---|---|---|---|
| **Answers measured** | 21,327 | 1,276 | 1,178 | **1,178** | ~1,154 |
| **Flagged answers** | 1,906 | 129 | 96 (−27) | **88 (−41 flags / −31.8%)** | **~74 (−55 flags / −42.6%)** |
| **Flag rate** | 8.94% → 6.85% | 10.1% | 8.1% | **7.5% (−2.6pt)** | **~6.4% (−3.7pt)** |
| **Gated-off dims** | — | 2 | 2 | **2 (0 regressions)** | 2 |
| **Spend (24 listings)** | ~$0.10 / 310 | `11,396 µ$` | `9,908 µ$` | **`9,888 µ$` ($0.00041/item, −13.2%)** | `~$0.00038/item` |

**5 Concrete Empirical Wins Discovered From the Live JEV Runs:**
1. **Harness catch on `photo_quality`:** `jev-judge-model.ts` L975 does not apply `questionVariants.drop` to `TIER1_JEV_IMAGE_QUESTIONS`, so `photo_quality` stayed active in the A/B runs (14–15 flags out of 24!). In the 411-listing audit, `photo_quality` is **`45.5%` flagged (avg conf `0.53`)** — nearly a coin flip — and grep confirmed **zero verdict or honesty-gate consumers**. Removing it directly from `TIER1_JEV_IMAGE_QUESTIONS` in Phase 1 immediately eliminates those ~14 flags too.
2. **Dropping the 6 aesthetic/photo dims eliminates 32.2% of ALL JEV flags** (`613 / 1,906` across 411 listings) with **0 verdict regressions**.
3. **Second-pass JEV cleanup (`cleanability` + `disassembles_stated`) was a massive win:**
   - Tightening `cleanability` criteria (*"sealed non-porous casings like electronics/tools/metal = level 3 wipe_or_dishwasher"*) cut `cleanability` flags **`14 → 9` (−36%)** while keeping it live for Parents!
   - Converting `disassembles` (29.7% flagged at N=411) to a stated-fact noul `disassembles_stated` dropped flags **`8 → 0`**!
   - `stated_deadline_urgent` landed **`0/24` flags**.
4. **Modal collapse confirmed at N = 411:** `craft_tier` collapsed **66% (`259/377`)** into `everyday_decent`; `aesthetic_style` collapsed **73% (`273/361`)** into `utilitarian_generic` (165) or `modern_contemporary` (108).

---

### B. Live Batch LLM Results — Thinking ON vs OFF + v2.1 2×2 Contact-Sheet Head-to-Head (`flash` vs `flash-lite`)

We tested across the exact same **24 live listings** (13 multi-photo listings stitched into labeled 2×2 768×768 JPEG contact sheets via `sharp`):

| Pass & Config | Alignment (Zod) | Tokens (in + out) | Total Cost (24 items) | Cost / Listing | Batch Latency | Empirical Verdict |
|---|---|---|---|---|---|---|
| Label Reader — `gpt-5-nano` | Timed out (`ECONNRESET`) | — | — | — | >45s | Default reasoning stalled on 24 items; skip. |
| Taste Curator v2 — `flash` (think ON, 1 img) | 24/24 | `14,944 + 23,097` | `$0.06223` | `$0.00259` | `44.7s / 56.3s` | Thinking burned 80% of output cost + mild `dealShock` inflation. |
| Taste Curator v2 — `flash` (think OFF, 1 img) + separate Label Reader | 24/24 | `19,174 + 10,561` | `$0.03216` | `$0.00134` | `6.2s + 16–17s` | Clean, but paid for a redundant Label Reader call and only saw photo 0. |
| **v2.1 Single-Pass `flash` (`thinkingBudget: 0`, 2×2 contact sheet, merged brand)** | **24/24 (100%)** | **`14,294 + 9,095`** | **`$0.02703`** | **`$0.00113`** | **`20–25s`** | **PRODUCTION WINNER:** **Zero extra image tokens** for up to 4 photos/item! Caught **14/14 text brands + 2/2 photo brands** (`Serta`, `Swans Down`) + box models (`Wagner Model 301`, `GE Just Cut Colorado Spruce`), picked **3/13 better `heroPhotoIndex`**, nailed `3/3` `qualityFlags` & `6/6` `craftTier=not_applicable`! |
| **v2.1 Single-Pass `flash-lite` (`thinkingBudget: 0`, 2×2 contact sheet, merged brand)** | **24/24 (100%)** | **`14,294 + 9,887`** | **`$0.00539`** | **`$0.00022`** | **`16–17s`** | **FALLBACK / BACKFILL WINNER (5× cheaper!):** Caught 14/14 text + 2/2 photo brands, **but** softer editorial judgment (called Bose & 65" Samsung TV `everyday_decent`, missed `mostly_trash_lot` on `Free stuff!`, ignored conditional verbosity on 2 expired items). Use for cost-breaker fallback & brand-only backfills. |

**2 Subtle Quality Catches From Eyeballing v2.1 Live Output (Fixed in Plan Below):**
1. **Strict `z.enum(...)` required on `aestheticStyles` and `roomContexts`:** When left as `z.string()`, Flash invented `"farmhouse_modern"`, `"den"`, `"rec_room"` and Flash-Lite invented `"pop_culture"`. Lock both to closed enums in Zod + prompt!
2. **`function_unstated` copy guardrail:** On `Electric Massage Chair` (`func="not_specified", gaps=["function_unstated"]`), Flash's `whyNotable` wrote *"A functioning electric massage chair..."* — add explicit rule: *"When JEV reports `function_unstated`, NEVER write 'functioning' or 'working' in `pickerHook` or `whyNotable`."*

#### Calibration & Quality Proof (`thinkingBudget: 0`, 24 Live Listings)
- **Modal collapse shattered:**
  - `craftTier`: `{"everyday_decent": 13, "budget_flatpack": 5, "solid_craft": 4, "diy_salvage": 2}`
  - `dealShock (0–3)`: `{"0": 10, "1": 7, "2": 3, "3": 4}` — only true gems hit `3` (Bose, 65" Samsung TV, Leesa King Mattress, Pottery Barn King Bed)
  - `scrollStopper (0–3)`: `{"0": 12, "1": 7, "2": 3, "3": 2}` — only TWO `3`s: **1960s Econolite Traffic Light** & **65" Samsung TV**
  - `aestheticStyles`: **empty `[]` on `16/24` (67%)** — zero forced `modern_contemporary` onto tools, electronics, appliances, mattresses, or consumables (**G6 solved!**)
  - `brand_comp_check` escalations: **`3/24` (12.5% — right on target!)** — Bose QuietComfort, 65" Samsung TV, Leesa King Mattress.
- **Label Reader buried-brand wins (100% text-grounded, 0 false positives):**
  - Found **`Article`** inside `"FREE STUFF - CURB ALERT"`, **`Pottery Barn`** inside `"Eastern King Bed Frame with Drawers"`, **`Whirlpool`** inside `"Washing machine"`, **`Econolite`** (`12-8-8`) inside `"1960s Traffic Light"`, **`GOgroove`** (`SonaVERSE BX`) inside `"Ten portable speakers"` — **none of those 5 brands were in the title!**
  - Meanwhile on `"King mattress and box frame free"`, Label Reader honestly returned `null` (not in text) and Taste Curator visually read **`Serta`** (`Serta Perfect Sleeper`) right off the mattress label photo → proves the value of `brandSource: "stated_in_text" | "visible_in_photo" | "none"`.

#### Edge-Case & Curb-Alert Scorecard (Live Empirical Evidence)

| Edge Case | JEV Inspector Read | Taste Curator (`thinkingBudget: 0`) Read | Design Verdict for v2 |
|---|---|---|---|
| **Electric Massage Chair** (`lst_ac413ce9`) | `keeper`, `not_specified`, `infoGaps=["function_unstated"]` | `dealShock=0`, `styles=[]`, `visualAppeal=0`, hook: *"Well-used burgundy electric massage chair for relaxation"* | JEV owns the gamble badge (`function_unstated`); Curator avoids hyping a worn unstated chair. |
| **Free Massage Chair (WORKS)** (`lst_a7007755`) | `keeper`, `working`, `infoGaps=["condition_undersold"]` | `fixPayoff=weekend_project`, hook: *"Working but worn black massage chair, needs new padding"* | Cleanly differentiates working+cosmetic project from unstated gamble. |
| **Free. Free** (`lst_39747000`) | `needs_review` (expired pantry via `past_usable_life`) | `dealShock=0`, `fixPayoff=low_roi_junk`, hook: *"Expired pantry items, mostly food, free for pickup"* | Held by JEV so never reaches Tier 1.5 in prod. |
| **Free stuff!** (`lst_3e62b52c`, **`curbAlert=true`**) | `keeper`, `curbAlert=true`, `pile` (11 JEV flags) | `dealShock=0`, `scrollStopper=0`, `visualAppeal=0`, `styles=[]`, hook: *"Mixed curb pile of random household goods"* | **WRITTEN PROOF FOR EXCLUSION:** Zero signal added over JEV + photos. Exclude `curbAlert=true` from Tier 1.5! |
| **FREE STUFF - CURB ALERT** (`lst_e53ffcb2`, **`curbAlert=false`**) | `keeper`, `lot`, `curb_fcfs`, `item_identifiable=0.97` | Label Reader caught **`Article`**! `visualAppeal=2`, `styles=["vintage_retro","rustic_farmhouse"]`, hook: *"Assorted curb furniture: Article table, vintage rocking chairs, kids chairs"* | **KEEP IN TIER 1.5!** Identifiable curb drops can contain designer brands — only `curbAlert=true` mystery piles skip Tier 1.5. |
| **3 first response tests** (`lst_25c4e115`) | `needs_review`, `image_text_conflict`, `not_working`, `surface_finish=ceramic_stone`(!) | `brand=First Response`, `dealShock=0`, `styles=[]`, `rooms=[]`, hook: *"Expired First Response pregnancy tests, for disposal"* | **Caught 1 schema bug:** forced `craftTier=budget_flatpack` because `craftTier` lacked `"not_applicable"`. **Fixed in v2 schema!** |
| **Bose QuietComfort** (`lst_d6491d7f`) | `keeper`, `working`, `condition_undersold`, JEV `craft_tier=everyday_decent`(!) | `craftTier=solid_craft`, `brand=Bose`, **`dealShock=3`**, **`fixPayoff=easy_high_roi`**, `escalate=["brand_comp_check"]`, hook: *"Bose QuietComfort headphones, working, just need new ear pads"* | **Flagship win:** turns a JEV `poor`/`heavy_restoration` item into the #1 Fixer + Deal Shock gem on the feed! |
| **1960s Traffic Light** (`lst_51532a37`) | `keeper`, `not_working`, `audienceCollector=true` | `brand=Econolite`, `craftTier=solid_craft`, **`scrollStopper=3`**, `fixPayoff=weekend_project`, `styles=["industrial","vintage_retro"]` | **Flagship Weird & Wonderful win!** |

---

## 2. Phase 1 — JEV Battery Trim, Sharpening & Tier-B Promotion (Refined)

**Goal:** Shrink JEV from **52 → 47 questions** (same exact order!), cut overall flag rate by **~43% (`10.1% → ~6.4%`)**, cut JEV spend by **~13–15%**, and expose the rock-solid Tier-B JEV facts + `stated_deadline_urgent` + `disassembles_stated` with **zero new LLM calls**.

### Exact JEV Delta (Zero Order Changes)
- **Drop 7 noisy/offloaded questions:**
  - From `TIER1_JEV_TASTE_QUESTIONS` + `IMAGE_DELEGATED_SPINE_KEYS`: `aesthetic_style`, `craft_tier`, `silhouette`, `color_palette`, `surface_finish`, and choice `disassembles` (`29.7%` flagged at N=411 → replaced by stated-fact noul below!)
  - From `TIER1_JEV_IMAGE_QUESTIONS`: `photo_quality` *(verified via grep: zero verdict/gate consumers; `45.5%` flagged at N=411)*
- **Sharpen 1 existing question in place (proven −36% flags!):**
  - `cleanability` — add explicit sealed non-porous casing anchor (*"electronics, tools, metal, plastic, glass, sealed wood = level 3 wipe_or_dishwasher"*). Proven live: **`14 → 9` flags** on the 24-listing corpus!
- **Add 2 text-side stated-fact nouls (proven 0/24 flags each!):**
  - `stated_deadline_urgent` (*"explicit near-term deadline: must go today, by 5pm, moving tomorrow"*)
  - `disassembles_stated` (*"listing explicitly states it is already disassembled, legs come off, or folds flat"* — drops `disassembles` from **8 flags → 0 flags**!)
- **Keep & Promote 4 already-measured Tier-B JEV facts** (trapped in `verdicts.structuredAttributesJson.tasteSpine`):
  - `roomContext` (`13.6%` flagged, avg conf `0.83`, balanced across all 10 rooms!) + free **`secondaryRoomContexts`** (`p >= 0.2`)
  - `setupHiddenCost` (`9.5%` flagged, avg conf `0.82`)
  - `takeAllRequired` (`2.7%` flagged)
  - `fragility` (`23.4%` flagged — honest mid-ladder, useful for pickup prep)

### Concrete Files for Phase 1
1. **Standalone Contract PR:** `packages/contracts/src/domains/catalog.ts`
   - Add `roomContext`, `secondaryRoomContexts`, `setupHiddenCost`, `takeAllRequired`, `fragility`, `disassemblesStated`, `deadlineUrgent` to `CatalogProjectionAttributesSchema`.
   - Keep `photoQuality` optional for backwards compatibility (populated by Tier 1.5 `photoClarity`).
2. `packages/core/src/ports/llm/jev-judge-model.ts`
   - Remove the 7 dropped questions from `TIER1_JEV_TASTE_QUESTIONS`, `TIER1_JEV_IMAGE_QUESTIONS`, and `IMAGE_DELEGATED_SPINE_KEYS` (and fix `questionVariants.drop` to also filter `TIER1_JEV_IMAGE_QUESTIONS`!).
   - Apply the proven `cleanability` wording update; add `stated_deadline_urgent` and `disassembles_stated` to `TIER1_JEV_QUESTIONS` (text-side).
   - In `mapAnswers`: harvest `secondaryRoomContexts` (`p >= 0.2`), map `deadlineUrgent` + `disassemblesStated`, and remove `photo_quality` read.
3. `packages/core/src/domains/judge/catalog-projection.ts` & `packages/core/src/domains/demand/taste-ledger.ts`
   - Project all 7 fields in `verdictFacets()`; add `room_context` and `setup_hidden_cost` to `countableTags()`.
4. Repin golden hash + update `jev-judge-model.test.ts` and `catalog-projection.test.ts`.

---

## 3. Supply-Side "Object of Desire" Contract (`SupplyDesireProfile` v2)

Refined directly from the 24-listing live probe! Every tweak below addresses a real issue caught by eyeballing the live outputs:

### Key Schema Refinements from Live Testing
1. **Added `craftTier: "not_applicable"`** — fixes consumables, ephemera, and living plants (`3 first response tests`, `laminated Dalai Lama`, `century plant`) being forced into `budget_flatpack` or `diy_salvage`!
2. **Explicit `brandSource` + `brandModel`** — distinguishes `stated_in_text` (code-verified from Label Reader, 100% trusted!) vs `visible_in_photo` (e.g., `Serta Perfect Sleeper` read off the mattress photo tag!) vs `none`.
3. **Trimmed verbose output fields** to save ~25% output tokens per batch:
   - Cap `vibeTags` to **3–5** (down from 6) and `pairingTags` to **0–2**.
   - Keep `visualSummary` crisp (≤ 20 words) and `pickerHook` ≤ 10 words.
   - Drop redundant `claims` from the batch JSON unless needed (the existing `pickerHook` + `whyNotable` + `visualSummary` + JEV facts already cover card receipts; dropping 6 prose claims per item cuts another ~20% output cost!).
4. **Tightened `fixPayoff` rule** — `"not_applicable"` for all working/passive/living items (`century plant` fix); reserve `easy_high_roi` / `weekend_project` strictly for items needing repair or cosmetic restoration (like Bose earpads, Whirlpool washer, director's chair frame, 1960s traffic light).

```ts
export const DesireAestheticStyleSchema = z.enum([
  "mid_century", "scandinavian", "minimalist", "modern_contemporary", "industrial",
  "bauhaus_brutalist", "art_deco", "vintage_retro", "antique_ornate", "boho_organic",
  "rustic_farmhouse", "traditional_classic", "japandi_wabi", "eclectic_quirky"
]);
export const DesireRoomContextSchema = z.enum([
  "living_room", "dining", "bedroom", "home_office", "kitchen_coffee",
  "entryway", "nursery_kids", "patio_garden", "garage_workshop", "hobby_creative", "personal_carry"
]);

export const SupplyDesireProfileSchema = z.strictObject({
  schemaVersion: z.literal(2),

  // 0. Supply Modality & Agent Actionability (solves consumables today + future-proofs "everything free")
  supplyModality: z.enum(["physical_object", "curb_pile", "consumable", "digital_perk", "service_or_skill", "experience"]),
  agentActionable: z.enum(["auto_claimable", "human_pickup_required", "external_link_only"]), // deterministic $0 from sourceKind + modality

  // 1. Craft & Maker (replaces JEV's collapsed craft_tier + adds code-grounded brand)
  craftTier: z.enum([
    "heirloom_designer",
    "solid_craft",
    "everyday_decent",
    "budget_flatpack",
    "diy_salvage",
    "not_applicable" // consumables, ephemera, living plants, curb piles — proven 6/6 clean!
  ]),
  brand: z.string().max(80).nullable(),
  brandModel: z.string().max(80).nullable(),
  brandSource: z.enum(["stated_in_text", "visible_in_photo", "none"]), // $0 deterministic brandGroundedInText()
  brandTier: z.enum(["cult_designer", "respected_brand", "mass_market", "unbranded"]),

  // 2. Value & Arbitrage ("Deal Shock" + Fixer ROI)
  retailValueBand: z.enum(["under_30", "30_to_150", "150_to_500", "over_500", "unknown"]),
  dealShock: z.number().int().min(0).max(3),        // 0=ordinary, 1=nice score, 2=major find, 3=holy grail
  fixPayoff: z.enum([
    "not_applicable",
    "easy_high_roi",
    "weekend_project",
    "parts_harvest",
    "low_roi_junk"
  ]),

  // 3. Aesthetic & Visual (replaces JEV's 6 offloaded dims — strict enum prevents invented strings!)
  aestheticStyles: z.array(DesireAestheticStyleSchema).max(2), // EMPTY [] when utilitarian (~83% in v2.1!)
  colorMood: z.enum(["warm_natural", "cool_monochrome", "earth_organic", "bold_pop", "neutral", "mixed"]),
  visualAppeal: z.number().int().min(0).max(3),     // editorial attractiveness (distinct from legibility)
  photoClarity: z.enum(["poor", "legible", "clear"]),
  heroPhotoIndex: z.number().int().min(0).max(3).default(0), // real cover pick from 2x2 contact sheet!
  vibeTags: z.array(z.string().max(40)).max(5),     // 3–5 concise snake_case descriptors
  visualSummary: z.string().max(220),               // 15–20 word literal visual eyes for future LLM lenses

  // 4. Serendipity & Delight
  scrollStopper: z.number().int().min(0).max(3),    // novelty / surprise / conversation-piece score
  scarcityFeel: z.enum(["commonplace", "uncommon", "rare_find", "one_of_a_kind"]),
  appealBreadth: z.enum(["crowd_pleaser", "taste_specific", "hyper_niche"]),

  // 5. Space & Pairing Context
  roomContexts: z.array(DesireRoomContextSchema).max(3), // strict closed enum — countable in Taste Ledger!
  lifeChapters: z.array(z.enum([
    "moving_in", "new_baby", "home_office_upgrade", "hosting",
    "small_space", "weekend_maker", "plant_parent", "pet_owner"
  ])).max(3),
  apartmentFootprint: z.enum(["shelf_or_drawer", "small_space_friendly", "standard", "oversized_statement"]),
  pairingTags: z.array(z.string().max(50)).max(2),

  // 6. Editorial Micro-Copy, Soft Quality Flags & Optional Escalation
  pickerHook: z.string().max(110),                  // 6–10 word crisp card subtitle (never claims "working" on function_unstated!)
  whyNotable: z.string().max(220).nullable(),       // null when dealShock=0 && scrollStopper=0 && visualAppeal<=1
  qualityFlags: z.array(z.enum(["expired_or_disposal", "stock_photo_only", "mostly_trash_lot"])).max(2), // soft-demote + JEV eval feedback, never rejects
  escalationFlags: z.array(z.enum(["brand_comp_check"])).max(1),

  // 7. Optional Specialist Appraiser Enrichment (auto Tier 2, top ~10-15% only)
  escalation: z.strictObject({
    modelName: z.string().max(120).optional(),
    verifiedRetailLowCents: z.number().int().nonnegative().optional(),
    verifiedRetailHighCents: z.number().int().nonnegative().optional(),
    dealShockConfirmed: z.boolean().optional(),
    escalatedAt: z.iso.datetime()
  }).optional()
});
```

### Storage & GIN Countable Mirror (Phase 2)
- **`listings` table (`packages/db/src/schema/supply.ts`):**
  - `desireProfile: jsonb("desire_profile").$type<SupplyDesireProfile>()`
  - `desireScoredAt: timestamp("desire_scored_at", { withTimezone: true })`
  - `desireEscalatedAt: timestamp("desire_escalated_at", { withTimezone: true })`
  - Partial index on `(status, desire_scored_at)` for `< 5ms` sweep selection.
- **Mirror countable subset into GIN-indexed `listings.attrs`:**
  `craftTier`, `brand`, `brandSource`, `brandTier`, `retailValueBand`, `dealShock`, `fixPayoff`, `aestheticStyles`, `colorMood`, `visualAppeal`, `photoQuality` *(populated from `photoClarity`)*, `scrollStopper`, `scarcityFeel`, `appealBreadth`, `lifeChapters`, `apartmentFootprint`, `vibeTags`.
- **Wire `taste-ledger.ts` `countableTags()`:** emit `craft:*`, `brand:*`, `brand_tier:*`, `style:*`, `color_mood:*`, `vibe:*`, `life_chapter:*`, `footprint:*` so client-side Taste Ledger & `For you` ranking work immediately once built.

---

## 4. Phase 3 — Single-Pass Batch Vision-LLM "Object of Desire" Engine (Tier 1.5, v2.1)

Everything below is proven by our v2.1 live 24-listing head-to-head runs (`artifacts/desire-v21-flash-dev.md` & `desire-v21-flash-lite-dev.md`).

### A. Model & Runtime Configuration (`packages/core/src/ports/llm/models.ts`)
- **`desireBatcher` (Primary Taste Curator):** `google/gemini-2.5-flash` with **`providerOptions: { google: { thinkingConfig: { thinkingBudget: 0 } } }`**
  - *Measured live (single-pass + 2×2 contact sheet + merged brand):* **`24/24` (100%)** Zod-valid, **`$0.00113/listing`**, **20–25s / 12 items**, 14/14 text brands + 2/2 photo brands + 3/13 upgraded `heroPhotoIndex`.
- **`desireBatcherFallback` (Breaker Fallback / Brand-Only Bulk Backfill):** `google/gemini-2.5-flash-lite` with **`thinkingBudget: 0`**
  - *Measured live:* **`24/24` (100%)** Zod-valid, **`$0.00022/listing` (5× cheaper!)**, **16–17s / 12 items** — kept as cost-breaker fallback & standalone brand-only parser (not primary, due to softer `craftTier`/`qualityFlags` judgment vs Flash).

### B. Single-Pass Vision Batch + 2×2 `sharp` Contact Sheet (`packages/core/src/ports/llm/desire-batcher.ts`)
1. **Parallel R2 Fetch + 2×2 Contact Sheet (`sharp` — already installed in root `package.json`!):**
   - For listings with 1 photo: send `model.jpg` directly (`tiles=1`).
   - For listings with 2–4 photos: fetch up to 4 `model.jpg` variants in parallel (`Promise.all`) and stitch into **one labeled 768×768 JPEG grid (`[0][1]/[2][3]`)** → **exact same ~258 image tokens as 1 photo**, yet unlocks real `heroPhotoIndex` selection and catches defects/brand tags in secondary photos!
2. **Single-Pass Merged Brand + Desire Call:**
   - **Batch size:** Hard cap **`12` listings per call** (proven 100% alignment across all 4 live batches!).
   - **Inputs per item:** `[ITEM i | id=lst_xxx | tiles=N]` + compact JEV verified facts (`cat`, `cond`, `mat`, `func`, `mech`, `qty`, `size`, `gaps`) + sanitized `<untrusted_listing id="...">` text + AI SDK v7 `{ type: "file", data, mediaType: "image/jpeg" }` (zero deprecation warnings).
   - **Prompt guardrails (proven in v2.1):**
     - **3 Fixed Calibration Anchors** (IKEA Lack floor · solid-wood/KitchenAid mid-high · Herman Miller/Bose/65" TV grail).
     - **Conditional verbosity:** If `dealShock===0 && scrollStopper===0 && visualAppeal<=1`, emit `whyNotable: null` and `pairingTags: []`.
     - **Honesty guardrail on unstated function:** If JEV reports `func === "not_specified"` / `function_unstated`, NEVER say `"functioning"` or `"working"` in `pickerHook` or `whyNotable`!
     - **Strict closed enum lists** for `aestheticStyles` and `roomContexts` (matching Zod enums).
   - **$0 Deterministic Brand Grounding & `agentActionable` (post-parse in code):**
     - Run `brandGroundedInText(item.brand, title, description)` → stamps `brandSource: "stated_in_text"` (trusted) vs `"visible_in_photo"` (visual-only, e.g. `Serta` tag on mattress) vs `"none"`.
     - Compute `agentActionable` deterministically from `sourceKind` + `supplyModality` ($0).
   - **Resilience:** Save all Zod-valid items immediately; retry missing/invalid IDs individually (max 1 retry). Never alters verdicts or safety gates; `qualityFlags` only soft-demotes in feed ranking and logs capability-corpus candidates.
3. **Standalone Brand-Only Utility (`packages/core/src/ports/llm/brand-parser.ts`):**
   - Kept decoupled solely for Tier-0 free dictionary matching + optional `gemini-2.5-flash-lite` bulk brand-only sweeps (~`$0.00005/listing`), no longer called redundantly inside the Vision sweep!

### C. Sweep Selection, Curb-Alert Exclusion & Layer-B Retirement
1. **`packages/core/src/domains/judge/desire-sweep.ts`**
   - Query:
     ```sql
     select l.*
     from listings l
     inner join lateral (
       select verdict, condition_grade from verdicts
       where listing_id = l.id order by created_at desc limit 1
     ) v on true
     where l.status = 'ACTIVE'
       and v.verdict = 'keeper'
       and l.desire_scored_at is null
       and coalesce(l.attrs->>'curbAlert', 'false') != 'true'
     order by l.created_at desc
     limit $1
     ```
   - **Curb-alert exclusion empirically justified:** `"Free stuff!"` (`curbAlert=true`) scored `dealShock=0, scrollStopper=0, visualAppeal=0, styles=[]` — zero value over JEV + photos. Identifiable curb drops (`curbAlert=false`, like `"FREE STUFF - CURB ALERT"` with an **Article outdoor table**) stay INCLUDED and shine!
   - Checks daily model-cost breaker before each batch; records cost receipts in metering ledger.
2. **Route & Schedule:**
   - `POST /v1/judge/internal/desire-batch-sweep?limit=12` in `apps/api/src/routes/judge.ts`
   - Cron in `apps/api/vercel.json`: `"*/5 * * * *"` (and/or direct tail-call at the end of `/v1/supply/internal/ingest-poll` when new keepers land).
3. **Retire redundant 1-by-1 scraped `layerB` producer:**
   - In `packages/core/src/domains/judge/service.ts` (`L1106–1109`), skip per-listing `runLayerBProducer` for `lane === "ingest"` keepers once `desireBatcher` is live (saves `~$0.00115/listing`, making Tier 1.5 **cost-neutral**!). Keep fast 1-by-1 path only for `lane === "client"` first-party posts so snap-to-give stays instant.
4. **Dev Backfill Script:** `scripts/backfill-desire-profiles.ts` (`resolveAdminScriptLane()`, default `--dev`, `--batch-size=12`, `--limit`, `--dry-run`). Backfilling all ~355 active non-curb dev keepers costs **`~$0.45` total** and finishes in ~8 minutes!

---

## 5. Phases 4 & 5 — Optional Escalation & Client-Side Matching Handoff

- **Phase 4 (Optional for v0 — The Specialist Appraiser):**
  - Auto Tier-2 `brand_comp_check` (`desire-escalation.ts` on `claude-haiku-5.5`) fires ONLY on `escalationFlags.includes("brand_comp_check")` (**measured live: `3/24 = 12.5%`**, capped at `maxEscalationsPerSweep = 2`).
  - All deep interactive questions (repair ROI, giver questions, car/room fit, ad-hoc appraisal) belong to the separate **client-side "Ask Hoardr about this"** Scout button (alongside existing `POST /v1/supply/listings/:id/dig-deeper`).
- **Phase 5 (Browse, Embeddings & Day-1 Editorial Shelves — Ready for Future Client Desires):**
  - Hydrate compact `desire` (`supplyModality`, `agentActionable`, `craftTier`, `brand`, `brandSource`, `brandModel`, `brandTier`, `retailValueBand`, `dealShock`, `fixPayoff`, `aestheticStyles`, `colorMood`, `visualAppeal`, `scrollStopper`, `scarcityFeel`, `roomContexts`, `lifeChapters`, `apartmentFootprint`, `vibeTags`, `pickerHook`, `whyNotable`, `visualSummary`, `heroPhotoIndex`, `qualityFlags`) on `browseLocalInventory`, `GET /v1/supply/listings`, and Scout/MCP `browse_local_inventory`.
  - Add optional GIN-backed SQL filters on `listings.attrs` (`supplyModality`, `roomContext`, `minCraftTier`, `minDealShock`, `minScrollStopper`, `aestheticStyle`, `brand`, `brandTier`, `fixPayoff`, `vibeTag`).
  - **Re-embed `listing_embeddings` from clean desire text** (`pickerHook + visualSummary + brand + craftTier + aestheticStyles + vibeTags + roomContexts`) instead of raw Craigslist boilerplate — instantly upgrades Scout semantic search AND *"More like this"* browsing on the existing HNSW pgvector index!
  - **Zero-LLM Day-1 Editorial Shelves** ready immediately on top of `attrs` (*Today's Standouts · Named Brands · Worth Fixing · Weird & Wonderful · Curb Radar*) + optional 3-hour shared Metro Curator LLM pass (~`$0.04/day` per metro).

---

## 6. Execution Order & Verification Checklist

1. **Phase 1 PR(s):** Standalone contract PR (`catalog.ts` — 7 promoted/new JEV attrs) → JEV trim PR (`jev-judge-model.ts` drops 6 including `photo_quality` + adds `stated_deadline_urgent` + harvests `secondaryRoomContexts`, `catalog-projection.ts`, `taste-ledger.ts`, repin golden hash) → `pnpm check:types`, core/contracts vitest, live `battery-variant.ts --dev` review pass confirming flag rate `≤ 7.0%`.
2. **Phase 2 PR:** Standalone contract PR (`SupplyDesireProfileSchema` v2 + countable mirror in `CatalogProjectionAttributesSchema`) → dev DB migration (`desire_profile`, `desire_scored_at`, `desire_escalated_at` + partial index) → `taste-ledger.ts` countable tags wiring.
3. **Phase 3 PR:** `models.ts` roles (`brandParser`, `desireBatcher`) → `brand-parser.ts` + `desire-batcher.ts` (`thinkingBudget: 0`, AI SDK `file` parts, 3 anchors, code brand grounding) → `desire-sweep.ts` (excluding `curbAlert=true`) + `/v1/judge/internal/desire-batch-sweep` cron → disable redundant 1-by-1 `layerB` on `ingest` lane → unit tests + dev backfill smoke (`--limit=24`, then full dev corpus).
4. **Phase 5 PR:** Hydrate `desire` onto `browseLocalInventory`, `GET /v1/supply/listings`, and Scout/MCP `browse_local_inventory` → ready for the client-side Serendipity Homepage UX track!
5. **Phase 4 PR (optional, post-v0 feed launch):** Add auto `brand_comp_check` Specialist Appraiser if homepage cards want verified dollar retail ranges beyond coarse `retailValueBand`.
