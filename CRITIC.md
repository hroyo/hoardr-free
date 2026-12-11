# Brutally Honest Review: Hoardr’s JEV Implementation

**Date:** 2026-12-08. Verified against `feature/judge-catalog-m1` @ `f133201` — all claims reference live code, not the removed-question pruning (which was mostly correct). Benchmark: TypeSafe’s System One reference (`how-to-build-with-system-one`, `images.md`, `confidence.md`, `primitives/advanced.md`, `patterns/*`, `cookbooks/sde_cascade.md`).

> **Status update 2026-12-09 — now a delegation work order.** The surgical tier is partially executed; each item below carries a status tag. Read the "Executor context" section at the bottom before touching anything — the worktree is shared with a second agent stream and naive `git checkout` will destroy uncommitted work.

---

## 1. Verdict

Our JEV implementation is **half-blind to photos, produces zero taste metadata, throws away calibrated probabilities, and violates TypeSafe’s image API limits.** The System Two lane is already designed and queued — it just hasn’t landed.

1. **As an image analyzer:** Most physical/friction questions never see the photos; `model.jpg` violates TypeSafe’s hard image constraints; photo condition answers overwrite text answers with no confidence check.
2. **As a metadata producer:** Emits only 8 coarse practical fields — no taste, no brand, no flaws, no comp value, no visual summary.
3. **As System One → System Two:** Not yet landed (it’s the top queued item in `TASTE_MATCH_ENGINE.md` §8). Meanwhile probabilities are flattened at `0.5`, and a broken confidence mean distorts the composite score.

---

## 2. Concrete Bugs

### A. The battery is blind to the listing’s photos — **FIXED**
`runRawBattery` (`jev-judge-model.ts:415-453`): the main call passes `state` (text only). Only the 5 `TIER1_JEV_IMAGE_QUESTIONS` get `imageState`. **`material`, `size_class`, `weight_class`, `cleanability`, `renovation_effort`, `quantity_shape`, and all 4 determinability nouls never see the photos.** Snap-to-Give (`supply.ts:822-855`) makes it worse: photo-only drafts run the text battery on `"(untitled draft)"` / `"(no description provided yet")` placeholders, producing `unknown`/hallucinated fields that `generateListingCopy` then treats as authoritative.

> **Routing decision (2026-12-09):** do NOT fix this by passing images to the whole battery — that multiplies image-token spend per listing. The cheaper correct shape is moving the physical-spine questions *into the image slice* (which already sees photos). This belongs inside the **lane-composition restructure currently being built by a parallel agent stream** (`composeTier1Questions(lane)` / `INGEST_ONLY_QUESTION_KEYS` in the same file) — coordinate, don't parallel-edit. The Snap-to-Give placeholder problem is part of the same lane work (the draft endpoint should compose a client-lane question set, not feed placeholders to the ingest set).
>
> **Fixed 2026-12-10 (surgical stream, on top of the landed lane work):** `runRawBattery` composes `composeTier1Questions(lane)` and splits out `IMAGE_DELEGATED_SPINE_KEYS` (4 determinability nouls + `size_class`/`material`/`quantity_shape`/`weight_class` + `cleanability`/`renovation_effort`) into the image slice whenever `modelImages` exist — the physical spine now reads pixels on the call that already pays image tokens, with `TypeSafe-Danger-Zone-Images` set. `item_kind`/`item_condition` stay text-side (the pixel axes `photo_item_kind`/`photo_item_condition` already mediate). Image-call failure falls back to a text-only spine pass — never unmeasured. Snap-to-Give runs `lane: "client"` + real `modelImages`, so drafts stop extracting physical facts from placeholder prose.

### B. Sequential calls + missing image header on beam descent — **FIXED**
Text battery and image battery are `await`ed **sequentially** despite the "parallel" docstring (`:428`, `:440`), and the subcategory call (`:489-496`) passes `imageState` **without** `TypeSafe-Danger-Zone-Images: true`.

> **Fixed 2026-12-09:** the image-slice promise now fires before the text battery await (true parallelism), and the beam-descent call sends the danger-zone header. Committed `f1a4eed` / hardened 2026-12-10 (beam descent also wrapped in try/catch — a failed subtype call now loses only leaf precision, not the battery).

### C. `model.jpg` violates TypeSafe’s `images.md` hard limits — **PARTIALLY FIXED**
*Any violating image fails the entire request — no partial answers.*

| Requirement | Our code | Failure | Status |
|---|---|---|---|
| Both dims ≥ 280px | `>= 256` floor in `composition.ts:68`, `supply.ts:814`, `catalog-review.ts:245` | 256–279px photos 400 the whole batch | **FIXED** — all three floors reconciled to 280 (`encodeModelJpeg`'s upscale floor); a sub-280 variant is now only reachable as a legacy pre-fix artifact |
| Both dims ≤ 1568px | `.resize({ width: 768, withoutEnlargement: true })` — width only (`image-processor.ts:136`) | Tall images 413 the whole batch | **FIXED** — `fit: "inside"` both dims, committed `94d6b3e` |
| Baseline JPEG | `.jpeg({ quality: 82, mozjpeg: true })` (`:138`) | `mozjpeg` defaults to **progressive** in `sharp` — needs `progressive: false` | **FIXED** — `progressive: false` pinned, committed `94d6b3e` |

> **Deploy note:** ~~`94d6b3e` is committed but NOT deployed~~ — **deployed since** (`api.dev.hoardr.free` runs `0a7fe4f` as of 2026-12-15).

### D. Ungated condition override + refusal blast radius — **FIXED**
- ~~`photo_item_condition` unconditionally overwrites `item_condition`~~ — **FIXED 2026-12-09:** override now requires `photo_item_present` ≥ 0.7 AND the photo condition answer clearing `LOW_CONFIDENCE`. *(The `itemType` photo path was always properly presence-gated.)*
- ~~`experimental_decide` throws `Experimental_DecisionRefusalError` if **any one question** refuses — one refusal throws away the other ~18 valid answers.~~ — **FIXED 2026-12-10:** verified the SDK contract (`ai@7.0.188` — error carries `questionIds`, all answers discarded). `decideWithRefusalRecovery` drops refused questions and re-asks the rest (bounded at 3 rounds), stamping `{type:"refusal"}` markers; refused ids surface as `refusedFields` on the battery answers and `refusedQuestions` on the raw battery. Integrity-noul refusals (`scam_or_commercial`, `requires_payment`, `scam_wire_transfer`, `scam_shipping_or_delivery_fee`, `offers_live_animal`) feed a new `model_refusal` hold gate — a model that declines to judge legitimacy can no longer wave a keeper through by degrading to "false". An all-refused battery still throws and degrades honestly.

---

## 3. Gaps vs TypeSafe Best Practice

1. **`NOUL_TRUE_THRESHOLD = 0.5`** (`:39`). TypeSafe recommends routing `≤0.3` / `≥0.7` and giving the middle band its own outcome. `requires_payment = 0.51` hard-rejects a free item; the calibrated uncertainty signal — the entire point of JEV — is discarded. **OPEN — belongs to Stage 2** (3-band routing only makes sense once the escalation lane exists to consume the middle band).
2. **Flat `LOW_CONFIDENCE = 0.5`** across 3-way to 11-way Choices and Scores (`:41`). `0.5` confidence means `p_max = 0.67` on a 3-way vs `0.55` on an 11-way. `item_condition` has no gate at all. **FIXED 2026-12-10** — `choiceConfident` thresholds the probability on the *picked* option (`CHOICE_P_FLOOR = 0.5`, arity-free per confidence.md) for every committed choice: `item_kind`, `material`, `quantity_shape`, `exchange_kind`, subtype picks, and beam-descent candidates. The text-side `item_condition` now carries the `LOW_CONFIDENCE` gate the photo path already had.
3. **Zero contrastive criteria.** `item_kind` (10 options), `material` (11), `quantity_shape` (5), and all 47 subcategories pass `criteria: { option: null }` — no `what`/`not_for`/`examples`, no taxonomy subtrees. JEV guesses `home_goods` vs `furniture` unaided. **FIXED 2026-12-10** — `ITEM_KIND_DESCRIPTIONS` carry each branch's taxonomy subtree in the criteria (cross-branch confusion resolves at the coarse level); `MATERIAL_DESCRIPTIONS`, `QUANTITY_SHAPE_DESCRIPTIONS`, and `SUBTYPE_DESCRIPTIONS` (all taxonomy leaves) carry what/not_for boundaries. Visual exemplar criteria (§5) remain the underused superpower — that's Stage-1A work.
4. **`evidenceP` mixes legitimacy with completeness** — ~~averages confidence across text-only spine fields including ones whose companion noul said "not determinable"~~ **FIXED (uncommitted) 2026-12-09:** fields whose companion noul votes not-determinable are now excluded from the mean entirely. Zero test repins were needed — the fix is behavior-preserving on well-formed evidence and only lifts listings previously punished for legitimate unknowability. Note `minKeeperConfidence = 0.25` was a deliberate permissive-floor decision (`02c3c15`), not forced by this math — and the first real verdicts show a healthier median composite (~0.71).
5. **Distributions destroyed at the boundary.** `mapAnswers` flattens every probability vector to one enum; `JevRawBattery` is never persisted. Downstream code can’t tell `P(zero_work) = 0.96` from `0.51`. **FIXED 2026-12-10** — `Tier1BatteryResult.raw` carries the full `JevRawBattery` (per-question probabilities, `imageAnswers`, `subcategoryAnswers`, `refusedQuestions`) and `judgeListing` persists it as `typedAnswersJson.jevRaw` on every completed tier-1. The escalation lane and calibration corpus now read `P(field=x)` instead of the flattened enum.
6. **Escalation lane not yet landed.** `needs_review` is the designed input queue for the System-Two pass (`f133201`, §8 queue). Until it lands, `rescue.ts` re-runs the same battery — fine for `gateway_recovery` retries (new evidence: the gateway is back), futile for genuine model-uncertainty reviews, where a self-consistent model returns the same answer. **FIXED 2026-12-10 (v1)** — `ReasonerJudgeModelPort` re-answers the same typed battery with prior JEV distributions + failed gates as evidence; the rescue sweep routes `rescue_interval_elapsed`-on-completed through escalation while `photo_evidence_changed`/`gateway_recovery` still recompute JEV (new evidence). Terminal rule: uncertainty-only holds admit with flags + `unknownsToAskGiver`; concern-class stays held and marked `escalated` so it never re-queues. Refused integrity fields from fix D are now real escalation triggers end-to-end.
7. **Wanted detection is regex-thin.** `notSupply` is just `/^\s*wanted\b/i` on the title (`service.ts:352`) — `ISO`, `looking for`, `LF`, `in search of` posts slip through and burn a full battery. Widen the Tier-0 regex; the exchange-demand axis itself (`requires_payment` → `exchange_kind`) is correctly scoped and should stay decomposed. **FIXED 2026-12-10** — now catches `iso`, `wtb`, `lf`, `in search of`, `searching for`, `seeking`, `looking for`, `need a/an/the/some/one/free`, `anyone have/got/selling`; "looking for a good/new/loving/forever home" is carved out (animal rehoming = supply, not demand).

---

## 4. Strategic Mismatch

Hoardr ingests **~50–150 listings/day per city**. One cheap vision-LLM call per listing at ingest is **~$1–2/month per city**. Squeezing everything through JEV’s beta image channel alone — emitting zero taste tags, zero visual summaries, zero brand/flaw/comp signals — starves the Taste Ledger, alerts, and chat agent to save pocket change.

---

## 5. Target Architecture

This is the same architecture already committed in `TASTE_MATCH_ENGINE.md` §8 — cheap vision producer, JEV as closed-set verifier, LLM escalation lane — so treat this section as the implementation shape for a chosen direction, not a new proposal. Two TypeSafe patterns, each in its lane:

- **SDE cascade** for open-ended perception: cheap Vision LLM emits claims (`visualSummary`, `vibeTags[]`, `visibleBrandModel`, `visibleFlaws[]`, `missingPartsOrHiddenCosts[]`, `settingContext`, `compatibilitySpecs`, `roughCompRangeUsd`); JEV verifies each checkable claim with a Noul (`true = unsupported`), `max`-aggregated; only flagged claims escalate.
- **System One → System Two** for closed-set judgment: JEV battery (integrity nouls, image-text coherence, practical spine, countable taste spine) with 3-band routing; uncertain/refused/contradicted **fields** escalate to a reasoner — not the whole listing, and only on calibrated triggers.

```
Listing (text + up to 4 prepared JPEGs)
 ├─ 0. Deterministic pass: hard vetoes + cheap regex/verbatim facts, clean state
 ├─ 1A. Cheap vision LLM → open claims JSON   ┐ parallel
 └─ 1B. JEV multimodal battery (images on    ┘
        ALL physical/taste questions, header set, raw probabilities persisted)
 ├─ 1.5. Beam descent (with header) + JEV verifier nouls over 1A’s claims
 └─ 2. Escalate ONLY: gate uncertainty (0.25–0.75), image-text contradiction,
       high-stakes low-confidence fields, refusals, high-exit-risk items.
       Unresolvable → admit with explicit `unknownsToAskGiver[]`.
```

**Two underused superpowers:** (1) **visual criteria** — anchor `craftTier`/`aestheticStyle`/`condition` options with 2–3 reference photos each; (2) **taxonomy subtrees** in `item_kind` criteria — pass each branch’s children so cross-branch confusion disappears for free (fixes §3.3).

---

## 6. Execution Order

1. **Surgical fixes** — **all landed 2026-12-10.** 256px→280 floors reconciled (C row 1); per-question refusal recovery + integrity-refusal hold gate (D); physical spine moved into the image slice (A, per the routing decision); contrastive criteria + taxonomy subtrees (§3.3); raw distributions persisted to `typedAnswersJson.jevRaw` (§3.5); wanted regex widened (§3.7); picked-probability gating + text condition gate (§3.2). Committed alongside the already-landed parallel batteries, beam header, condition gate, evidenceP, and encoding constraints. ~~**Deploy still pending** — `api.dev.hoardr.free` runs pre-surgical code.~~ **Deployed** — hosted dev runs `0a7fe4f` (2026-12-15), well past the surgical commits.
2. **Stage 1A + 1.5:** cheap vision perception pass + JEV claim-verifier nouls. **Landed 2026-12-10** (producer pass + cascade A rungs 0–2, `TASTE_MATCH_ENGINE` §8).
3. **Countable taste spine:** `aestheticStyle`, `craftTier`, `colorPalette`, `surfaceFinish`, `silhouette`, `visualWeight`, `roomContext`, `handoffSetting`, `setupAndHiddenCost`, `environmentExposure`, `disassembles`, `take_all_required`, `photos_contradict_text`, `is_stock_photo` — with visual exemplar criteria where it matters (field spec: `docs/archive/LEGACY_AUDIT.md` §I1). **Landed 2026-12-10** as `TIER1_JEV_TASTE_QUESTIONS` (12 dims; `stock_photo_only`/`photo_retail_capture` added 2026-12-15 covering `is_stock_photo`). Contract PR to promote dims remains open.
4. **Stage 2:** 3-band noul routing; `needs_review` → real LLM escalation resolving only escalated fields; `unknownsToAskGiver[]` output. **Pull-escalation half landed** — `POST /listings/:id/dig-deeper` with G9 priors; push-escalation (auto 3-band routing) still open.
5. **Close the loop:** feed taste spine + probabilities into `taste-ledger.ts`, `worth.ts`, `FulfillmentPort`, mobile/chat UI. **Partially landed** — feed interactions fold into the ledger (2026-12-15); `worth.ts`/`FulfillmentPort` consumption remains.

---

## 7. Executor Context (read before touching the tree)

**Worktree hazard — RESOLVED 2026-12-10.** The interleaved streams committed in order: `f1a4eed` landed the lane-composition slice (`composeTier1Questions(lane)`, `INGEST_ONLY_QUESTION_KEYS`, `lane?: "ingest" | "client"`, `JudgePriorExtraction`/`deferred_to_draft`, plan-19 mobile tabs) and the surgical batch followed on top — spine delegation composes *through* `composeTier1Questions`, so both streams coexist cleanly in the committed tree. `apps/mobile` plan-19 work went out with the lane checkpoint; nothing surgical remains uncommitted.

**Verification contract** (run before every commit, all were green at status time):
- `pnpm check:types` at repo root — 11/11 turbo tasks
- `cd packages/core && pnpm vitest run` — 125/125
- `cd packages/evals && pnpm vitest run` — 31/31
- Golden corpus (`regression-backcheck.test.ts`) and evals behavior-surface hashes are **intentional-mutation pins**: when you intentionally change battery behavior, tests fail on hash mismatch — re-pin deliberately after eyeballing the diff, never blindly.

**Live-state facts:**
- Dev DB has one PROMOTED judge policy `pol_v2_permissive025` (`minKeeperConfidence` 0.25); v1 rolled back through proper lifecycle.
- `api.dev.hoardr.free` deployed at `f133201` — pre-surgical. Pipeline verified end-to-end: keepers flowing, catalog projections writing, median modelConfidence ~0.71 on first real verdicts.
- Branch: `feature/judge-catalog-m1`; commits `e9abb4a` (legacy deletion) → `80101a2` (docs/rename) → `02c3c15` (permissive floor) → `506fb48` + `f133201` (spec queue) → `94d6b3e` (encoding fix).
- The judge config zod parser is strict — unknown keys fail closed. The dev lane running stale code once degraded every verdict on unrecognized `barterAction`/`paymentRequiredAction` keys; after any config-shape change, the deploy must land before seeds/patches or nothing judges.

**Design constraints the founder has already decided** (don't relitigate):
- `needs_review` STAYS as a verdict but means *LLM escalation lane input*, never human review. Hard vetoes (injection/scam/payment/no-photo/age) never escalate.
- JEV's primary role is rich metadata production for the match engine, not gatekeeping. Borderline admits carry metadata flags; per-profile UX interprets.
- One extraction schema across both lanes — lane composition varies the question set, never the output vocabulary. Two schema copies is the drift trap this branch just spent a session killing.
- `missingPhotoAction: reject` is intentional and stays.

*Companion doc: [`CLAIM_DECISION_FRAMEWORK.md`](./CLAIM_DECISION_FRAMEWORK.md) — why humans claim or pass on free items, 24 factors × 6 pillars + UX.*
