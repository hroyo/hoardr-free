# Plan 17 — Jev as the Tier-1 decision renderer: battery remap and adoption path

**Status:** LANDED (2026-12-09) — `JevJudgeModelPort` is the sole Tier-1 renderer; the chat battery is deleted. The hierarchical itemType, noul signal vocabulary, and composite measured confidence shipped as designed. Superseded by the cutover: the `renderer` policy-field migration path (renderer is unconditional now) and `TypedJudgeAnswers` v2 (mapped-boolean bridge in place). Remaining items live in `docs/TASTE_MATCH_ENGINE.md` §8, not here.

**Cutover decision (2026-12-08, maintainer):** **Jev is Tier-1 — the only Tier-1 renderer.** The chat LLM is **Tier-2**, the tier *after* Tier-1 — producer of `listingState` claims, escalation for low-confidence/hazard cases, free-text and open reasoning. `gemini_battery` is not an alternate or "degraded" Tier-1 renderer: on Jev promotion it is deleted from the `JudgeModelPort` role entirely, and its `renderer` config value exists only as migration machinery. There is exactly one renderer per tier.
**Single source of truth:** this file specifies how `typesafe-ai/jev` becomes the default `JudgeModelPort` renderer for the judge battery — the field remap from chat-model schema to decision primitives, what stays code-owned, what chat models permanently own, and the adoption path through the plan-13 lifecycle machinery. Where silent: `plans/13-judge-catalog-machinery.md` (lifecycle/catalog machinery), `plans/14-deterministic-write-pass.md` (listingState write-pass), `plans/15-hoardr-listing-document.md` (the document contract Jev reads), `plans/16-judge-confidence-honesty.md` (the measurement floor that gates promotion) govern.
**Read-only evidence:** `packages/evals/jev-ablation.ts` — 13-listing × 4-condition live ablation (RAW / IMG / DOC / DOCIMG); TypeSafe docs (primitives, confidence, images, cookbooks `pre_parsed_value_extraction`, `sde_cascade`, `hierarchical_classification`, `llm_guardrails`).

---

## 1. The thesis

**The judge is two jobs, and they belong to different primitives.** Reading messy reality into structured claims needs a chat/vision model — free text, open-ended perception, OCR-ish reading. Judging those claims needs a decision model — typed questions with *measured* probability distributions. Today one Gemini battery does both, and its judgment half returns a self-reported `confidence` scalar we already proved dishonest (plan 16's AUROC question).

**Jev-first means the judgment half defaults to Jev; the reading/writing half is permanently a chat model's.** Gemini is not a fallback — it does things Jev cannot: extraction (producer for `listingState`, the plan-15 giver photo→document pass, and open aesthetic descriptors `vibeTags[]` + 15-word `visualSummary` for the Agent Harness reranker per `docs/TASTE_MATCH_ENGINE.md`), free text (`worthExplanation`, listing cleanup), open-ended reasoning (Tier-2 escalation, relational pairing/contrast reranking in `/chat`, the weird-listing long tail), flexible vision (arbitrary photo description/OCR; Jev vision is only Box/Noul/Choice). The architecture is **producer → verifier**: the chat model turns reality into structured claims, Jev decides on them, code consumes the probabilities.

**Objective vs. subjective boundary (`docs/TASTE_MATCH_ENGINE.md`):** Keep objective integrity probabilities (`scam_or_commercial`, `offers_live_animal`, `hazard_*`, `actionable`) stored distinctly from any universal `worth_alerting` composite so downstream taste matching can still admit niche/tinkerer/salvage items without re-judging historical inventory. Downstream demand-side uses of Jev follow TypeSafe's proven cookbooks only: closed countable spine classification (`parallel_questions`), LLM-proposed feature discovery (`autoresearch_feature_discovery`), progressive disclosure when city inventory grows (`skill_suggestion` / `infinite_cardinality_choice`), and chat memory gating (`basic_memory`) — never open tag generation or relational contrast reasoning.

The switch itself is an answers-contract change, not a prompt change: every field that was a written scalar becomes a measured distribution, and every free-text field dies (the schema was designed for prose written into typed slots).

Three things make this cheap to do honestly:

1. `listingState` (plans 14/15) is the **hand-off contract** between producer and verifier — the reason it exists at all. The ablation showed DOC ≈ RAW on plain-text questions; the document's payoff is integrity questions and the provenance/dedupe/image fields only it can carry. Frame it as *enabling*, not *improving*.
2. The plan-13 lifecycle machinery makes the renderer a **policy diff**: `renderer` becomes policy content; candidates shadow for free; promotion still requires golden evidence — now measured against an *absolute floor*, not a delta vs incumbent.
3. The measured probabilities are the whole point — replacing written confidence with trained-out numbers, not cost (though it is ~10× cheaper).

## 2. The battery remap

| current field | Jev shape | why |
|---|---|---|
| `confidence` scalar | **deleted** — real per-question probability + `confidence` come back free | the written scalar was the weak gate; Jev's number is measured |
| `estimatedFairValue{Low,High}Cents` | **Score over ordinal value bands** (worthless / <$10 / $10–50 / $50–200 / $200–1k / $1k+) | cents were fake precision; arithmetic is a documented weakness. Bands are honest and sufficient for policy floors |
| `scamSignals` / `hazardSignals` / `junkSignals` (free-text arrays) | **fixed Noul vocabulary** (wire_transfer, mold, bed_bugs, recalled_item, …) + one catch-all Noul "any hazard not in this list" | signal labels become enumerable policy; new signals land as code. Catch-all = the vaccination cookbook's `unlisted` pattern |
| `notes` | **deleted** — receipt stores per-question distributions | distributions are better audit evidence than prose; `needs_review` pointers become "uncertain on `hazard_bed_bugs` p=0.55" — better than a note |
| `conditionGrade` (6-enum) | **Score 0–4** or Choice over the 6 grades | ordered → Score; keep distribution, threshold on the deciding level's probability, not the mean (bimodal splits hide) |
| `itemType` (47-enum, dotted) | **hierarchical Choice** — `canonical_category` (11 options) → `item_subcategory` within winner (~5 options each) | flat 47-option Choice diffuses top-prob; this is the `hierarchical_classification` cookbook verbatim. 47 fits the 255 limit but fails the sharpness test |
| `offersLiveAnimal`, `evidenceSufficient` | **Noul** — direct | already atomic yes/no |
| `injectionAttempt` | **stays code-owned** — tier-0 regex + untrusted delimiters; optionally a *redundant* Jev Noul as second opinion | Jev is not adversarially robust (their own limits page). An injected post attacks the model asked to detect the attack — defense in depth, never the owner |
| `mustGoByAt` | **hybrid** — regex literal in `claims.must_go_by` (recall) + Noul "is there a deadline beyond what `claims.must_go_by` captured?" + date-parts extraction, code does calendar math | the `date_extraction` cookbook pattern; deterministic layer already owns common phrasings — model catches the tail |
| catalog enums (size/material/completeness/pickup_style/urgency) | **small Choices** — direct | already enumerable |

## 3. What stays code-owned — the trust boundary

- `injectionAttempt`, `hasPhotoEvidence`/`photo_count` vetoes, link extraction, dedupe facts, all `listingState` writes — code proves what it can prove.
- **`missingPhotoAction` is not a probability.** `photo_count = 0` is a deterministic fact → a hard gate, never a threshold on a Noul. Only probability-bearing answers (`offers_live_animal`, hazard Nouls, value band) graduate to numeric thresholds. Do not conflate gate inputs with model answers.
- Verdict composition stays in `decideJudgeVerdict` — gates consume typed answers through policy config. **No Noul probability becomes a veto by itself.**

## 4. The answers contract changes — three seams, not one renderer

"Renderer" understates it; the work is:

1. **`JevJudgeModelPort`** — implements `JudgeModelPort`; calls `experimental_decide` (`ai@7.0.188` — verify the API name against the installed SDK before wiring) via gateway model `typesafe-ai/jev-1.14.0`; sends `listingState` as `json` state part; question battery from policy content.
2. **`TypedJudgeAnswers` v2** — answers become distributions: `{ noul: probability, choice: {option, probabilities}, score: {score, probabilities, confidence} }`. Old written-confidence schema stays readable for old receipts (they are evidence, not rewritable).
3. **`decideJudgeVerdict` routing v2** — consumes probabilities: Noul three-band (>0.7 yes / <0.3 no / middle = review), Score thresholds on the deciding level's probability, Choice top-prob thresholds. Thresholds live in policy config — `liveAnimalAction` becomes a numeric policy field, not an enum.

`gemini_battery` is **deleted as a `JudgeModelPort`** once Jev promotes. The chat model's permanent jobs live outside the Tier-1 renderer role: `listingState` producer (extraction, prose) and **Tier-2** escalation (Step 4). If Jev retires or degrades, judgment degrades to deterministic-only `needs_review` under a degraded label — never silently back to a written-confidence battery (§6).

## 5. Adoption path

**Step 0 — corpus + calibration harness first (plan 16 P0).** Jev-first removes the incumbent-comparison gate but not the measurement gate: promotion is judged against an *absolute floor* — accuracy vs labels, Brier/ECE in bound, noise floor below threshold — and those numbers need ~100 labelled items. The 13-listing ablation is directional evidence, not a measurement. The harness is renderer-agnostic; run it on whatever is live.

**Step 1 — `listingState` lands (plan 14 P0/P1).** The producer→verifier contract. The write-pass is what makes Tier-1 a renderer change rather than a prompt rewrite. Expectation management: DOC ≈ RAW on text questions — the win is integrity questions + forward fields.

**Step 2 — Jev candidate through the lifecycle; promotion makes it the only Tier-1 renderer.** Policy config gains `renderer: "gemini_battery" | "jev_systemone"` — the `gemini_battery` value exists *only* as migration machinery so incumbent and candidate can shadow side by side. The Jev candidate goes EVALUATING; the deterministic 15% shadow sample produces real-listing divergence data for free; promotion requires golden evidence *against the floor* (Step 0), not a marginal delta over the incumbent. Promotion = Jev becomes the sole Tier-1 renderer and `gemini_battery` is deleted from the `JudgeModelPort` role (§4).

**Step 3 — probability-native routing.** `liveAnimalAction` and hazard checks graduate to numeric thresholds — the guardrails cookbook's two-threshold-per-hazard shape (action threshold + review threshold). `minKeeperConfidence` becomes a composite computed in code from question confidences — judgments from the model, arithmetic ours.

**Step 4 — Tier-2 = the chat model on the same `listingState`.** Low-confidence key questions or a firing hazard Noul → a chat model reads the document and reasons (gemini family / claude-haiku / gpt-5-mini). This is open-ended judgment's permanent home, not an emergency hatch — Jev-first is precisely what makes Tier-2 well-defined. Max-firing, not mean — one confident red flag is enough. Escalation rate joins world-drift metrics (it is the real cost dial).

**Step 4.5 — narrow image slice (earlier than full vision).** Our ablation already proved the cheap version: `item_condition` genuinely needs pixels (leather couch 1.73 text → 1.0 image; pots/pans actionable 0.16 → 0.89). Scope: *item-axis questions only* (condition score, item-kind confirmation, and closed visual taste spine) get `media.photos[0]` (`model.jpg`) as a file state part via per-question field references. Integrity questions stay text-only. No Box, no claim-vs-photo verification — just the proven win. **Prerequisite landed (2026-12-07):** `processListingImage` now stores a max-768px `model.jpg` JPEG variant alongside WebP UI variants (excluded from client `photoResponse`).

**Step 5 — full image ambitions, flagged.** Claim-vs-photo verification, image-vs-image dedupe ("same item as `dedupe.canonical_photo`?"), Box-per-item for curb piles. Behind a flag — `TypeSafe-Danger-Zone-Images` is preview API ("dreamer-ready" in their own words). This is also where the division of §1 completes: the plan-15 giver-producer is the chat model reading photos into document claims (`author_declared` provenance), Jev verifying each claim against the pixels — the vaccination-card recipe end to end.

## 6. Honest caveats

- **Jev is not adversarially robust** — tier-0 regex + untrusted delimiters + verified-facts-last ordering stay. Jev answers questions; it never sees raw trust boundaries (§3).
- **Pin `jev-1.14.0`, never `jev-latest`** — plan 16 M5's version-drift probe exists exactly for this; a threshold measured on N is a hypothesis on N+1.
- **Closed hosted vendor** — corpus, thresholds, harness stay ours. If Jev retires or degrades, Tier-1 degrades to deterministic-only `needs_review` under a degraded label — the chat LLM is Tier-2 (escalation *after* Tier-1), not an alternate renderer flipped in place of it; the producer/Tier-2 duties never depended on Jev at all.
- **webp rejected** — `png`/`jpg`/`jpeg` only. Resolved for new ingest (2026-12-07): `processListingImage` emits a max-768px `model.jpg` rendition in `variantsJson` alongside WebP UI variants (pre-cutover rows still need transcode-at-send via `sharp`). Also: **min-dimension filter** — ablation hit `Invalid image dimensions` on a thumbnail grab.
- **Image references multiply cost** — each `media.photos[0]` reference in a question re-adds the image to expanded input; one question per image role.
- **No alternative decision model exists on the gateway** — Jev is the only `evaluation`-type model; an unmet judgment need falls back to a general LLM with written confidence, losing calibration.
- **Cost/latency improve** (~$0.04/M input, output free, ~250ms; measured ~1.3k input tokens/listing) — nice, but calibration is the reason Jev is primary.

## 7. What not to do

- Don't ask Jev for text — `notes` dies, deliberately.
- Don't ask for numbers — value bands and date parts, never arithmetic.
- Don't let a Noul's probability become a veto by itself — gates consume typed answers through policy.
- Don't promote before the corpus can measure the floor (Step 0).
- Don't make `injectionAttempt` model-owned (§3).
- Don't keep the chat battery as an alternate Tier-1 renderer — Jev is the only Tier-1; the chat LLM's permanent jobs are `listingState` producer and Tier-2 escalation, work Jev cannot do (§1, Step 4).

## 8. Open questions

- **Score vs Choice for `conditionGrade`** — Score preserves ordinality; Choice preserves the 6 labels verbatim. Leaning Score + legend, but needs the golden corpus to arbitrate.
- **Catch-all Noul phrasing** — "any hazard not in this list" needs the list it negates to be enumerable in instructions; how is it versioned with the signal vocabulary? (Probably policy content, hashed like questions.)
- **Hierarchical itemType fallback** — if the coarse Choice misroutes (e.g. cables → baby_gear, observed in ablation), does the narrow question get a "none of these" hatch back to `miscellaneous`, or a second-chance Choice?
- **Per-question state slicing** — TypeSafe supports field references; do we send one combined `DOCIMG` state and point questions at fields (one request, cheaper) or separate requests per axis (cleaner isolation)? Leaning one request + field references.
- **`worth_alerting` weighting** — ablation showed `description_length` facts can drag the composite down on thin-but-real posts even when pixels prove the item (pots/pans: IMG 0.68 → DOCIMG 0.43). The synthesis question's field weighting needs corpus-tuned instruction wording, not just defaults.

## 9. Verification

- `JevJudgeModelPort` passes the same `JudgeModelPort` contract tests as `GatewayJudgeModelPort` and `FixtureJudgeModelPort` (fixture-backed decides for CI; live only in lane scripts).
- Golden corpus runs against the Jev renderer before any EVALUATING promotion — same gate as every candidate.
- The ablation script (`packages/evals/jev-ablation.ts`) widened to corpus scale serves as the standing DOC-vs-RAW evidence; rerun per renderer change.
- Shadow divergence report on the promoted-vs-candidate pair plus the Step-0 floor metrics (accuracy, Brier/ECE, noise floor) are the go/no-go evidence — existing machinery, no new dashboards.
