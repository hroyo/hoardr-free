# JEV Battery — Question-Health Audit

**Updated 2026-12-12 · functional-split graduated to production (G1+G2 closed); this doc is the gap ledger + test plan.**

The question-quality loop ran its course: 8 variants, 2 rounds, 12-listing pinned corpus. Flags 96→42 (16.7%→7.3%), gatedOff 68→0, +9% spend. Sections below: what shipped, the harness (still the tool for every change), the open gap inventory, and the next test series — each gap triaged across three routes: **fill it in the battery**, **escalate it**, or **leave it for the user to judge**.

---

## 1. What shipped (2026-12-12)

- **Battery**: 18 questions dropped (meta-nouls, dead Choice+gate pairs, `exchange_kind`), 4 reworded, 17 added (stated-fact `handoff_*`/`env_*` nouls, `item_outdoors`, `photo_quality`, 6× `audience_*`, `pitched_as_gift`).
- **mapAnswers**: absent gate = open; noul argmax composes `fulfillment.handoffSetting`/`environmentExposure`; namespaced output `fulfillment`/`audience`/`evidence`/`presentation` → `structuredAttributesJson`.
- **Contract promotion**: new facets are in `CatalogProjectionAttributes` → `verdictFacets()` → `projection.attrs` → `listings.attrs` (GIN). `countableTags` activated. `handoffSetting` now drives `inside_home_entry` gating — the dormant slot is live.
- **Post-change eval** (`artifacts/battery-review-dev.md`): 42 flags / 578 answers = 7.3%, gatedOff 0. Mapped output verified semantically (porch-held, infantChild ×2, collector, curb_fcfs, pet_smoke_free_stated; silent listings emit honest absence).

### Resolved findings ledger (historical detail deleted — artifacts keep the receipts)

| finding | resolution |
|---|---|
| F1 intrinsic determinable nouls dead-zone | **dropped 9+4** — meta-question irreducibly confusing; absent gate = open |
| F2 `exchange_kind` unconditional ask | **dropped** — scoped-ask machinery is the eventual fix (unscheduled) |
| F3 `disassembles` misfires on monolithic goods | **reworded** — one-piece semantics, `already_disassembled` key kept |
| F4 env/handoff invent on silent text | **replaced** — 9 stated-fact nouls + argmax composition; decisive, honest absence |
| F5 `needs_part` hidden catch-all | **reworded** — positive-evidence criteria |
| F6 `cleanability` category anchors | **reworded** — surface/cover + material anchors; verified on pack-n-play |
| R2 object criteria / cleanability nouls | **dead ends** — rejected by measurement, kept out |
| R2 `item_outdoors` / `photo_quality` | **shipped** — 0 flags / honest distrust sensor |
| R2 object instructions | **schema-legal** — applied to `requires_payment` only |
| audience-dims | **shipped** — 6 nouls; semantics = for-use-by facet, not demographic match |
| stock/catalog photos inflate pixel condition | **shipped 2026-12-15** — `photo_retail_capture` image noul; suppresses `photo_item_condition` override on a true vote, `evidence.photoRetailCapture` raw p, sweep confirm/veto vs Curator `stock_photo_only` (≥0.8 add, <0.5 veto). Variant eval: retail ≥0.67 vs real ≤0.10 over 18 listings |
| Straws `infantChild` 0.83 | **verified correct by eyeball** — toys/toddler rail in the lot photos |

---

## 2. The loop — how to test changes before coding them

`scripts/evals/battery-variant.ts` runs the same listings through the stock battery and a variant:

```bash
pnpm exec tsx scripts/evals/battery-variant.ts --dev \
  --variants=scripts/evals/variants/<file>.json \
  --limit=12
```

- **Variant file**: `{ name, description, set, drop, toImage, consumers }` — `set` merges `Experimental_DecisionQuestion` defs over the composed battery.
- **Score**: `flagged`/`flagRate` (lower better), `gatedOff`, `costMicros` guardrail (~15%).
- **Review mode**: no `--variants` = single-side production run + `mapAnswers` dump. Use for post-change verification.
- **Corpus**: pinned 12 ids in `artifacts/question-health-dev.md` headers; use `--listing=` for comparability (NOTE: explicit `--listing=` lists still get sliced by `--limit` — pass `--limit=22`).
- **Augmented corpus (2026-12-12)**: 10 functional-status listings added for the gap tests — `lst_ac413ce9` massage chair (powered, cosmetic-worn, function unstated), `lst_0964fd76` LG TV (working-stated), `lst_e6e1fadf` dishwasher (partial), `lst_addb69a2` rower (partial), `lst_b254cdde` Dell PC (dead), `lst_b3aa1313` chainsaw (gas-mechanical, dead), `lst_555291d8` piano (works + cosmetic damage), `lst_17dbf7e5` water dispenser (hedged "we think"), `lst_833a35da` airsoft (untested), `lst_556a23e8` kids bike (mechanical, unstated).
- **Graduate**: winning variant → edit `jev-judge-model.ts` + `mapAnswers` → `pnpm check:types`, core vitest, repin golden hash.
- **Dump tool**: `scripts/evals/answer-dump.ts` — full answers for any question set (artifacts only record flagged answers).
- **Stop when**: remaining flags are honest ambiguity — that's the sensor working, not a defect.

---

## 3. Open gap inventory (found 2026-12-12, massage-chair review)

Evidence listing throughout: `lst_ac413ce9` "Electric Massage Chair" — worn burgundy faux leather, white scuff streaks on massager rollers.

| id | gap | evidence |
|---|---|---|
| G1 ✅ | **`renovation_effort` conflates cosmetic + functional axes.** One 0–4 scalar; levels 0–2 are cosmetic (photo-measurable), 3–4 functional (mostly text-stated). Pristine-but-dead and torn-but-working can't both score honestly. Single-channel at a time — unlike the `item_condition`/`photo_item_condition` dual measurement. **Closed 2026-12-12: graduated.** | chair: works? unknown; leather failing. Score can't say which axis drove it. Also conf-0.20 coin-flips where "no evidence" vs "axis conflict" are indistinguishable. |
| G2 ✅ | **No powered/mechanical facet.** Nothing marks "has a motor/plug/parts that fail" — the population where functional state is photo-invisible. **Closed 2026-12-12: `is_mechanical_or_powered` graduated.** | chair `item_kind` = `furniture.seating` 0.93 (correct pick, wrong frame — it's seating *and* powered). |
| G3 | **No damage-type structure.** Scratches / stains / missing parts / water damage fold into one holistic score. Layer-B claims partially cover specifics ("visible wear and creasing" verified) but the massager-pad scuffs went through unclaimed — a producer miss. | chair: "fair" + one claim; scuffs not itemized. |
| G4 ✅ | **Undisclosed-wear signal discarded.** `photo_item_condition < item_condition` = photos look worse than the ad admits. Both numbers already measured; never compared. **Closed 2026-12-12: `evidence.wearUndisclosed` shipped.** | chair: text 2.0 (ad says "worn") vs photo 1.9. Small gap here — but the signal is free on every listing. |
| G5 ✅ | **Secondary category mass thrown away.** `item_kind` returns a full distribution; only argmax persists. Runner-ups ≥ floor could land in `attrs.secondaryKinds` — zero new calls. **Closed 2026-12-12: `evidence.secondaryKinds` shipped; attrs promotion pending retrieval need.** | chair: appliance 0.06 — correctly below floor. TV-stand-with-mount / desk+hutch are where it earns. |
| G6 | **Suspected: confident-wrong taste picks.** Open-world dims (`aesthetic_style`, `silhouette`, `surface_finish`, `color_palette`) have no `other` escape — honesty gate catches wobble, not conviction. | user screenshots: `modern_contemporary` 0.99, `bold_color` 0.51 on a brown item. Unconfirmed; needs corpus watch. |
| G7 | **Lots have no honest `item_kind`.** `photo_item_count: several` gates it, but there's no per-item detection — a pile of toys+wallets+mask can only pick one branch. | straws lot: `infantChild` fired correctly *despite* this (image channel), but `item_kind` can only name one thing. |
| G8 | **Whole-batch refusal discards.** `experimental_decide` throws all answers on first refusal, re-asks remaining — bounded at 3 rounds but pathological inputs could cost 3× a battery. | no observed case; design note. |

Working-as-intended (unchanged): taste-dim near-ties and low-conf flags = honest ambiguity; beam widening never triggering = corpus is unambiguous at branch level.

---

## 4. Next test series — three routes per gap

Every gap gets triaged: **(a) fill in the Tier-1 battery** · **(b) escalate** (Stage-2 haiku lane / Layer-B producer) · **(c) leave it for the user to judge** (claims + photos on the receipt already carry a lot).

### Test A — `functional-split.json` variant (G1+G2, battery fill — primary bet)

One design covering both gaps:

| question | channel | shape |
|---|---|---|
| `is_mechanical_or_powered` | image-delegated noul | "item's function depends on moving/powered parts whose failure isn't visible — motors, engines, gears, pumps, electronics, heating elements" (covers gas/mechanical: cars, mowers, bikes — not just electric) |
| `works_stated` | text-primary noul | "listing states it works / tested / fully functional" ('works great', 'tested', 'turns on') |
| `broken_stated` | text-primary noul | "listing states or implies it doesn't work or needs repair" ('as-is', 'for parts', 'needs motor/battery', 'doesn't turn on') |
| `partially_working_stated` | text-primary noul | "listing states some functions work and some don't" ('massage works but heat doesn't', 'remote missing') |
| `cosmetic_effort` | image-delegated score 0–4 | surface-restoration ladder: clean → wipe → steam/refinish → reupholstery |
| drop | `renovation_effort` | composed in `mapAnswers` |

**Functional status composition** (the proven stated-fact pattern — nouls decisive, absence honest): `works_stated` → `working`; `broken_stated` → `not_working`; `partially_working_stated` → `partial`; all-low → **`not_specified`** — the ad never says, which is a fact about the *listing*, not a failure of the measurement. The massage chair is the canonical case: ad lists features ("includes a control panel and massagers") but never says it works → `functionalStatus: not_specified`, not a guess. `is_mechanical_or_powered` marks the population where `not_specified` *matters* — nobody needs a works-declaration on a bookshelf, but a car, a mower, a massage chair, a treadmill all have parts that can be dead behind pristine photos. `renovationEffort` becomes derived: functional dominates (dead/not-specified trumps ugly on functional items), cosmetic caps at refresh.

**Pass criteria**: `functional_repair` fires precisely on stated-defect listings (need a few in corpus — massage chair + any 'for parts'/'as-is' listings); `cosmetic_effort` spreads honestly; flags ≤ +3 vs current 7.3%; spend ≤ +10%.
**Corpus note**: the pinned 12 are light on powered/stated-defect items — add 2–3 mechanical listings before running, or results won't discriminate.

### Test B — zero-cost derivations (G4+G5, code only)

- `mapAnswers`: `conditionGap = textCondition − photoCondition` → `evidence.wearUndisclosed` when > 0.5.
- `projectCatalogExtraction`/verdict attrs: `secondaryKinds` = `item_kind`/`photo_item_kind` runner-ups with P ≥ 0.2.
- **Verify** via review-mode dump — no variant run needed, no model spend. If `secondaryKinds` never fires ≥0.2 on the corpus, that's the correct outcome — note it and move on.

### Test C — escalation probe (G6, maybe G7 — escalate route)

The Stage-2 lane (`escalation-model.ts`, haiku) exists for field-level rescue; Layer-B (gemini producer) already writes verified claims. Probe whether the bigger model *resolves* what Tier-1 wobbles on:

- **G6**: feed the 4 screenshot listings' taste dims through the escalation model directly — does haiku pick style confidently *and correctly* where JEV picked confidently-wrong? If yes → escalation trigger = "tasteSpine dim flagged or all-low" becomes a real routing rule. If haiku also wobbles → the vocabulary itself is wrong, not the model — argument for the `other`-option variant instead.
- **G7**: one-off escalation prompt on the straws lot — "list the distinct item classes visible" — see if enumeration is good enough to justify a `several → escalate` routing rule.
- **Cost check**: escalation is ~10× a Tier-1 battery; a trigger must be rare (flags are 7.3% now — that volume is fine; a per-listing trigger is not).

### Test D — `other`-option variant (G6, battery fill — second bet)

Add `other: "identifiable style outside this list"` back **only** to `aesthetic_style`/`silhouette`/`surface_finish`/`color_palette`. Measure: does flag rate rise (mass dilution, the reason it was stripped) or does it catch real out-of-vocabulary items? Run head-to-head against the Test-C escalation probe — whichever resolves G6 cheaper wins.

### Route ledger — where each gap lands

| gap | fill in battery | escalate | user judges |
|---|---|---|---|
| G1 cosmetic/functional | **primary** — Test A | no (findable facts, Tier-1 price) | partial — first-party form could self-declare "works?" |
| G2 powered facet | **primary** — Test A | no | no |
| G3 damage types | variant if matching needs structure (`damage_*` nouls measurable) | **partially covered today** — Layer-B claims carry specifics | **default route** — verified claims + photos are judgeable now |
| G4 undisclosed wear | **primary** — Test B, free | no | no |
| G5 secondary kinds | **primary** — Test B, free | no | no |
| G6 confident-wrong taste | **second bet** — Test D | **first bet** — Test C probe | fallback — matcher damping; user taste feedback corrects over time |
| G7 lots | no (multi-pass out of Tier-1 scope) | **candidate** — Test C enumeration probe | **default** — "several" badge + pile photos already let users judge |
| G8 batch refusal | code fix (per-question isolation), not a question problem | — | — |

### Order of operations

1. **Test B** (free, code-only) — derive + dump.
2. **Test A** (variant on augmented corpus) — the real battery change.
3. **Test C** escalation probes — answers whether G6 is a vocabulary problem or a model-size problem; that determines Test D's fate.
4. Corpus watch continues for G6 evidence (confident-wrong picks on real listings).

---

## 5. Test-series results (2026-12-12, augmented 22-listing corpus)

### Test B — derivations landed (`evidence.wearUndisclosed`, `evidence.secondaryKinds`)

`mapAnswers` now derives `wearUndisclosed` (text−photo condition gap ≥ 0.75) and `secondaryKinds` (kind-distribution runner-ups ≥ 0.2, photo channel preferred). `judge-model-port.ts` evidence schema extended; fields flow to `structuredAttributesJson` via the existing forward. Verified: 289/289 unit tests, review run `artifacts/battery-review-dev.{md,json}`.

- **`wearUndisclosed` fired 3/22** (kitchenware, sofa, mattress — mapped photo-weighted condition sat below the text claim on all three). Sensible rate; photo-eyeball for precision is follow-up.
- **`secondaryKinds` fired 5/22** — and the catches are real: chainsaw `outdoor.tools`+`appliance`; rower `miscellaneous`+`appliance` and airsoft `miscellaneous`+`electronics` (both *taxonomy-boundary* cases — no fitness/sports canonical exists, the runner-up preserves the true read); mattress `+baby_kids`, decor `+baby_kids`, piano `+electronics` (debatable — "Wurlitzer" hints electric to the model).
- **Verdict: both keep.** `secondaryKinds` promotion to `attrs` (contract field) is the follow-up once it's shown useful to retrieval.

### Test A — `functional-split` variant: STRONG PASS

`artifacts/battery-variant-functional-split-dev.{md,json}` — flags 87→89 (+88 answers, flagRate 8.2%→7.8%), +4.5% spend inside guardrail. Noul composition (`scripts/evals/answer-dump.ts`) on the 10 functional listings:

| listing | composed | expected | ✓ |
|---|---|---|---|
| LG TV "works perfectly" | working (0.98/0.03/0.02) | working | ✓ |
| Dell XPS "needs drive+switch" | not_working (0.04/0.97) | not_working | ✓ |
| Rower "works great, console damaged" | partial (0.97/0.95/**0.98**) | partial | ✓ canonical partial |
| Dishwasher "occasionally won't turn on" | partial (0.96/0.91/**0.98**) | partial | ✓ |
| Chainsaw "worked till cord broke" | not_working (0.98 argmax) | not_working | ✓ gas-mechanical facet fires 0.95 |
| Piano "scratches, plays well" | working (0.98) + cosmetic 1.7 | works+rough | ✓ **the G1 split demonstrated** |
| Airsoft "needs battery, untested" | partial (0.81) | partial | ~ defensible |
| Water dispenser "works (we think)" | works 0.81 vs broken 0.56 | hedged | ~ needs margin rule |
| Kids bike "outgrew it" | not_specified (all ≤0.05) | not_specified | ✓ |
| Massage chair | not_specified + powered 0.97 + cosmetic 2.0 | anchor case | ✓ |

- `is_mechanical_or_powered` 8/10 decisive-correct (0.93–0.98 incl. the **gas chainsaw** — the widened facet works); honest edges: piano 0.61 (acoustic = borderline), kids bike 0.47 (gears are the real edge).
- `cosmetic_effort` spreads honestly (TV 0.1 → piano 1.7 → chair 2.0); 4 low-conf flags = surface ambiguity, honest class.
- **Composition rule discovered**: simultaneous fires are real (rower/dishwasher trip all three nouls — the ad literally claims both poles). Rule: argmax wins; if a second state also clears 0.5 and margin < 0.3 → `partial` (mixed claims = the honest reading). Chainsaw keeps `not_working` (margin 0.4); water dispenser → `partial` (margin 0.25 — the hedge lands correctly).

### Test A — GRADUATED to production (2026-12-12)

`renovation_effort` removed; production battery now carries `is_mechanical_or_powered`, `works_stated`/`broken_stated`/`partially_working_stated`, `cosmetic_effort`. `mapAnswers` composes `fulfillment.functionalStatus` (`working|not_working|partial|not_specified`, margin rule above) and derives `catalog.friction.renovationEffort` (functional dominates → `functional_repair`; `not_specified`+powered → `unknown`; else cosmetic map). Contract promotion: `CatalogFunctionalStatus`/`CatalogCosmeticEffort` enums, `attrs.functionalStatus`/`mechanicalOrPowered` via `verdictFacets()`, `countableTags` emits both. Verified: `pnpm check:types` 11/11, 289/290 unit tests (1 unrelated mobile token-discipline failure, pre-existing on user's in-flight branch), review run `artifacts/battery-review-dev` (22 listings, 1145 answers, 83 flags = 7.2%, gatedOff 0) + `artifacts/battery-review-functional-dev` (10-listing friction check).

Friction decomposition on the functional subset — the split working end to end:

| listing | functionalStatus | mech | cosmetic | renovationEffort (derived) |
|---|---|---|---|---|
| LG TV | working | true | none | zero_work |
| Piano "scratches, plays well" | working | true | moderate | **cosmetic_refresh** — works, looks rough: the G1 case |
| Massage chair | not_specified | true | unknown | **unknown** — powered + unstated |
| Rower / dishwasher / airsoft | partial | true | none–light | functional_repair |
| Dell PC / chainsaw | not_working | true | light–moderate | functional_repair |
| Kids bike | not_specified | false | light | light_prep (gears edge, honest) |

**Composition refined (2026-12-12, post-graduation)**: the `not_specified`+powered → `unknown` override was dropped — `renovationEffort` now reports the measured cosmetic floor and functional uncertainty stays in `functionalStatus`/`mechanicalOrPowered` where it belongs. `unknown` fires only when cosmetic is also unmeasurable (the massage chair's `cosmetic_effort` wobbles right at the honesty gate — 2.4 at conf 0.46 — so it reads `unknown` on flagged runs; when the gate clears, it reads `cosmetic_refresh`).

### Test C — escalation probes: fixed the lane + answered G6/G7

`scripts/evals/escalation-probe.ts` (new): runs JEV battery → feeds raw+mapped as `escalation` prior into `ReasonerJudgeModelPort`. **The lane had never run live** (census: escalated=0) — the probe caught two latent bugs, both fixed in `escalation-model.ts`:

1. **strictObject rejected echoed state** — the reasoner dumps input-state/prior keys into output (~60 unrecognized keys on first call). Fix: outer `z.object` (strips echoes, real fields still validated) + prompt rules "emit ONLY schema fields / bare enum values".
2. **`notes` 500-char cap rejected honest reasoning** — the reasoner's 550-char note explained the faux-leather enum gap. Fix: escalation notes cap → 1200.

**Probe findings** (4 listings, ~$0.013/escalation ≈ 30× a battery):

- **G6 taste dims: abstain-or-parrot, not fix.** Straws + bobblehead → `tasteSpine: {}` — the reasoner *declines* the vocabulary where JEV filled dims ("scandinavian" on a crib photo — abstention is right). Water dispenser + chair → verbatim parrot of the prior. Read: **G6 is a vocabulary/route problem, not a model-size problem** — escalation won't pick better, it just won't pick. Test D (`other` option) promoted to the live bet; escalation's empty-tasteSpine is itself a usable "vocabulary didn't apply" signal.
- **G7 lots: escalation handles via `unknownsToAskGiver`, not enumeration.** Straws lot: caught the photo-set inconsistency ("slingshot doesn't match"), flagged nonsense title↔photo gap, asked "what exactly is being offered: crib, bed frame, mattress, or the wooden slingshot?" The ask-the-giver path IS the lot mechanism — no structured enumeration needed.
- **Prior-anchoring confirmed**: verbatim prior echoes on 2/4 — when field-level escalation lands, send priors **only for the flagged fields** so independent dims get independent judgment.
- **unknownsToAskGiver is the reasoner's best output** — surgical questions every time ("does it dispense cold AND hot?", "does it power on and run ALL massage functions?", "is the crib complete or only the slat base?"). This field is the escalation lane's real product.

### Route verdicts after the runs

| gap | route decided |
|---|---|
| G1+G2 | **DONE — graduated to production** (results above) |
| G4+G5 | **battery fill — shipped (evidence ns; secondaryKinds → attrs later)** |
| G3 damage types | user-judges (Layer-B claims + photos); revisit if matching needs structure |
| G6 confident-wrong taste | **Test D `other`-variant is the live bet** (C showed escalation abstains, doesn't fix) |
| G7 lots | **pull-escalate** (user-triggered) on `photo_item_count=several` — unknownsToAskGiver carries it; pile photos+claims also let users judge |
| G8 batch refusal | code isolation fix, unscheduled |
| NEW G9 | prior-anchoring: field-level priors only (record above) |

### Escalation model — DECIDED: pull, not push (2026-12-12)

No automatic pipeline escalation. Rationale: the gaps escalation could address are facts only the **giver** knows (function state, lot contents, repair history) — no model size closes an information gap that lives in the seller's head, and auto-escalating flags (~7% of answers) spends ~30× a battery on listings nobody may open.

**Model**: judge output surfaces blind spots as attrs; the client renders a dig-deeper affordance; the **user triggers** the reasoner, whose product is `unknownsToAskGiver` (the question, never a re-measurement).

- Triggers (attrs already carry them): `functionalStatus=not_specified ∧ mechanicalOrPowered`, `photo_item_count=several`, `evidence.wearUndisclosed`, `imageTextMismatch`.
- Endpoint sketch (**built** — `supply.ts` `POST /listings/:id/dig-deeper`, mobile `digDeeperListing`): `ReasonerJudgeModelPort` with the listing's priors (flagged fields only, per G9) → returns `unknownsToAskGiver` + note; user-initiated latency (~seconds) is fine.
- Do NOT escalate flagged condition/cosmetic ordinals — mid-ladder wobble is irreducible judgment, not missing information (chair `cosmetic_effort` 2.4@0.46 is the sensor working).

---

## 6. Build list — status (2026-12-12)

| # | change | status |
|---|---|---|
| 1 | `evidence.infoGaps` — named gap list derived in `mapAnswers` (`function_unstated`, `lot_contents_unstated`, `condition_undersold`, `image_text_conflict`, `evidence_thin`) | **shipped** — verified on corpus: chair → `function_unstated`, straws lot → `lot_contents_unstated`+`evidence_thin` |
| 2 | Pull-escalation endpoint `POST /listings/:id/dig-deeper` → `ReasonerJudgeModelPort` → `unknownsToAskGiver` + `notes` + `infoGaps` echo; honors the daily model-cost breaker | **landed + deployed** (supply.ts; mobile `digDeeperListing` live on dev) |
| 3 | G9 — priors restricted to flagged (conf < 0.5) raw fields; mapped context trimmed to itemType/conditionGrade/infoGaps | **shipped** inside the endpoint |
| 4 | `secondaryKinds` → `attrs` contract field | **deferred** — retrieval doesn't consume it yet; evidence ns carries it meanwhile |
| 5 | Backfill: `judge-listing` gained `recompute` pass-through (without it, judged listings replay with stale attrs); `rejudge-catalog-projections.ts` sends `recompute: true` | **done** — 19 corpus listings re-judged live (16 keeper / 3 needs_review, 0 errors, fresh projections+attrs) |
| 6 | `deploy:dev` — gated the endpoint smoke AND the backfill | **done** — `api.dev.hoardr.free` live (rev d1ec3620db14); `dig-deeper` smoked on the massage chair: `infoGaps:["function_unstated"]` + surgical unknownsToAskGiver ("does it power on and run all massage modes?", "is the power cord intact?") ~$0.01/call |
| 7 | G8 batch-refusal → per-question isolation | unscheduled |
| 8 | `past_usable_life` noul → `junkSignals` re-armed (100-listing anatomy, "Free. Free" expired pantry kept at 0.48). Stated-fact reason for holding expired goods — text-only channel; photo can't read expiration on sealed packages. False-case guards documents ("warranty expired"). Consequence: needs_review via `model_flags_concern`, not reject — phrasing false-fires | **coded** — tests green |
| 9 | Set-vs-lot fix — `photo_item_count:several` overrode `quantity_shape` entirely (mattress+frame "pair" @0.8 never consulted). Now `several` sets the fallback only; confident pair/set wins. `pile` added to `lot_contents_unstated` triggers | **coded** — tests green |
| 10 | `plants_garden` canonical — `houseplant`/`outdoor_plant`/`seeds_cuttings`/`other`; `outdoor.garden` re-scoped to garden supplies (user: "plants are pretty popular") | **coded** — tests green |
| 11 | `attrs.infoGaps` projected (contract `CatalogInfoGapSchema` + `verdictFacets`); `GET /listings/:id` returns `attrs`; mobile `DigDeeperCard` shipped (badge → questions → copy) | **coded** — all typechecks + mobile lint green; deploy pending |
| 12 | **`postingMode: "curb_alert"`** — curb-side free-for-all piles are a *mode*, not a category (user: "announcement, not claimable — user just goes"). Composed: `quantityShape ∈ {pile,lot}` ∧ `itemOutdoors`/`curb_fcfs` context ∧ `item_identifiable` ≠ true (kind gets force-picked on piles — identifiability is the honest "can't name it" read). Mode-relative honesty: photo-confirmed pile = *complete* → sufficiency/confidence grade pile-presence, not the item spine; infoGaps suppress (no giver). `attrs.curbAlert` + mobile `CurbAlertNotice` card + DigDeeper suppression | **coded & verified** — "Free stuff!" replays as curb_alert keeper-for-mode (conf 0.68) vs prior needs_review |

## 7. Next test series

| test | what it validates | cost |
|---|---|---|
| **D — `other`-option variant** | Add `other` back to `aesthetic_style`/`silhouette`/`surface_finish`/`color_palette`; run head-to-head on the flagged-taste listings. Measure mass-dilution (flag-rate rise — the reason it was stripped) vs. real out-of-vocabulary catches. Gated on corpus watch: if confident-wrong picks keep appearing, this is the fix. | ~$0.02 |
| **E — probe round 2, flagged-fields-only priors** | Re-run the 4-listing escalation probe sending priors only for flagged fields (G9 fix). Check: does parroting drop? Is `unknownsToAskGiver` quality stable? This is the exact input shape the dig-deeper endpoint will use — de-risk it before building. | ~$0.05 |
| **F — `wearUndisclosed` precision eyeball** | Human-check the 3 flagged listings' photos vs. their ad text. Do the photos really look worse than claimed? Sets trust level before a UI badge. | free |
| **G — hedged-language boundary corpus** | More listings like "untested", "worked last season", "missing cord" — validate the margin rule's `partial` vs `not_specified` calls at scale. Needs corpus additions first. | ~$0.01 |
| **H — run-variance on borderline ordinals** | Same listing ×3 runs: does `cosmetic_effort` flip across the 0.5 gate run-to-run (chair: 2.0 clean → 2.4@0.46 flagged)? If it flaps, consider confidence hysteresis or accept flags as honest marginality. | ~$0.002 |
| **I — curb-alert detection capacity** | New mode's recall/precision on three classes: **(a) more curb piles** — "free stuff on the corner" posts → `curb_alert` should fire (does `item_identifiable` vote no reliably? does `item_outdoors`/`handoff_curb_fcfs` fire? does `quantity_shape` land pile/lot?); **(b) identifiable single items on a curb** — "free couch, first come at 5th & Main" → must stay `listing` (identifiability is the discriminator, not the outdoor context — a claimable couch on a curb is still a couch); **(c) indoor mixed lots** — boxed estate leftovers, "take all" posts → no curb context → stay `listing`. Also probe the **enumerated pile** boundary: "free stuff: couch, bike, boxes" — names items ∧ FCFS — which side should it land? Needs corpus additions: ~6–10 boundary listings. | ~$0.01 |
| **Backfill verification** | `rejudge-catalog-projections` dry-run on N existing rows → confirm new attrs populate, no regression on prior verdicts. | free |
