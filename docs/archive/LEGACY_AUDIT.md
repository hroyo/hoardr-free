# LEGACY_AUDIT.md — Dead Channels & Stale References (2026-12-10)

Sweep of the judge → match pipeline after the extraction-field pruning
(`completeness`, `eraStyle`, `environmentExposure`, `provenance`, `brand`,
`originalPriceCents`, `deadlineText`, `pickupStyle`, `urgency`, `mustGoByAt`,
`stairs`, `value_band`) and the battery rework (companion nouls, beam descent,
`carry_crew` derivation, `requires_payment`).

**Key fact the whole audit hinges on:** `listings.attrs` (the GIN-indexed
facet column, `packages/db/src/schema/supply.ts:59`) is written by
`writeCatalogProjection` (`sql-supply-repository.ts:228`) from
`projectionAttributes` — which emits exactly **8 keys**: `sizeClass`,
`dimensionsCm`, `material`, `quantityShape`, `carryCrew`, `weightClass`,
`cleanability`, `renovationEffort`. Every consumer reading any other key is
reading a dead channel unless unvalidated `attributesJson.attrs` happens to
carry it. Where a reader is "dormant," the question is deliberate-future vs
dead — see each item's disposition.

## How to delegate this document

This file mixes *implement-now* fixes, *decisions*, and *findings*. A
delegate should read `AGENTS.md` first (lane rules, verification discipline,
plan-ownership globs still apply — contract changes escalate).

**Implement now (§L "Gate" tier):** A1, H3 (golden `friction`/`risk`
compare + stub drift), `catalogCardFields` scope-or-comment, `probe-payment.mts`
deletion. These are mechanical and verified — proceed without asking.

**Decisions required — do not pick unilaterally:** B1–B3 dormant-channel
annotate-vs-prune (decision is per-reader: is it queued producer-pass
vocabulary or dead?), J4 `missingPhotoAction` (needs the no-photo-fraction
measurement first), J1 `minKeeperConfidence` (a calibration pass, not a code
edit), `catalogCardFields` if the answer is "deliberate scoping."

**Not delegation-ready:** §I simplifications (I1 spec table, I3 policy
inversion, I5 attrs single-home) — these are redesigns, not fixes; I2 + H5
belong *inside* the workflow-migration PR (§L). Sections C–E, G are findings
and verified-clean records — context, not tasks.

**Line numbers are approximate** — written across a live session; grep the
named symbol rather than trusting the `:NN`.

**Verify:** `pnpm test:unit` and `pnpm check:types` from repo root; golden
corpus changes require repinning (`pnpm test:unit` tells you the hash
command). Judge changes follow the policy-lifecycle path, never direct
config edits.

## Execution status — post-wipe deletion pass (executed 2026-12-10, dev DB wiped)

The database was wiped (all 42 public tables truncated) and reseeded with a
single PROMOTED judge policy v1 carrying the new-world config
(`minKeeperConfidence 0.68`, `missingPhotoAction reject`, `maxPostAgeHours 336`,
`paymentRequiredAction reject`, `barterAction hold` — no `minEvidenceScore`,
no `catalogExtractionEnabled`, no `fairValueFloorCents`). One legacy-shaped
v1 leftover row re-created by pre-surgery code mid-pass was deleted to
complete the wipe. Executed items:

- **A1 — fixed.** `taste-ledger.ts` reads `renovationEffort`; regression test
  added.
- **A2 — annotated, not pruned.** `match-corpus.ts` header documents the
  attrs as deliberate synthetic future vocabulary and notes the production
  shape difference (itemType/subcategory merge at the read boundary).
- **B1/B2/B3 — annotated dormant** at each reader site (fulfillment,
  taste-ledger, embeddings) as producer-pass-owned future vocabulary.
- **B4 — already absent** from the worktree; nothing to retire.
- **C3/D — `pickup_style` stub dropped**, `requires_payment` added to the
  Jev stub battery.
- **H3 — fixed.** Golden extraction compare now covers `friction` (and the
  fixture type exposes it); `risk` coverage remains via injection assertions.
- **`normalizedCategory` — deleted everywhere** (48 refs / 15 files). It was
  already a hand-copy of `itemType` in the Jev port — the audit's bug class
  incarnate. `Tier1BatteryCoreAnswersSchema` and the whole non-catalog
  battery path went with it.
- **`catalogExtractionEnabled` — deleted everywhere.** Catalog extraction is
  unconditional; `mergeTier1Answers` always merges catalog. The dead
  catalog-flag A/B eval test was removed with it.
- **`minEvidenceScore` — deleted everywhere** (type, zod, serializer, parser,
  policy-lifecycle patch keys). `PATCHABLE_KEYS`/`REMOVABLE_KEYS` updated.
- **Seed/anchor replaced.** `SEED_JUDGE_POLICY_CONFIG` is the post-wipe
  v12-equivalent; `ORIGINAL_JUDGE_POLICY_V1_CONFIG`/`DEFAULT_JUDGE_POLICY_CONFIG`
  are gone. The wipe made the configVersion-2 ceremony unnecessary — strict
  parsing is correct because no legacy rows exist.
- **`scoreWantAgainstListing` / `evaluateListingAgainstWants` — deleted**
  (both had zero call sites).
- **`catalogCardFields` — fixed to match its comment**: copies all attrs keys
  verbatim instead of a hand-picked 3-of-8 subset.
- **Produced-but-unused channel closed**: `fulfillmentPhysicalsFromAttrs` now
  maps `weightClass` and `dimensionsCm` (the port always accepted them).
- **Corpus pins re-pinned** for the intentional fixture mutations
  (`judgeGoldenCorpusHash` → `323b783ea24e3aa9`; M1 serialization hash →
  `f3ddd2f6…`).

**Still open:** C1/C2 TASTE_MATCH_ENGINE.md stale inventories (doc fix not
yet done), J1 calibration, J4 policy judgment (measurement in N3 stands),
§I redesigns, `legacyRankedCandidates` rename (still live as the in-memory
implementation for memory-backed evals — misnamed, not dead).

**Verification at execution time:** turbo `check:types` 11/11 green;
core 122/122, evals 31/31.
carry it.

## A. Bugs

### A1. `renovation` tag never accrues — key-name mismatch
`packages/core/src/domains/demand/taste-ledger.ts:83` — the scalar loop reads
`attrs["renovation"]`; the projection emits `renovationEffort`. The
`renovation:*` taste dimension can never accrue — the ledger silently
undercounts friction aversion on every fold. `cleanability` works (names
match); renovation is a **name mismatch, not a removed field**.
**Fix:** read `renovationEffort` (mapping to tag `renovation:`), or emit both.

### A2. Eval corpus exercises channels production can't currently produce
`packages/evals/src/match-corpus.ts:169-171` — fixtures inject
`attrs: { eraStyle: "mid_century", ... }` directly. Production `attrs`
producers don't emit `eraStyle`/`brand` today. `match-eval.ts:262` comment
still cites `brand`/`eraStyle` facets.
**Reframed on review:** corpus attrs were *deliberate* — `attrs` is an open
surface (unvalidated `attributesJson.attrs` passthrough; the future
giver-declared form / producer pass can legitimately write these keys) and
the fixtures simulate that writer. The real gap is narrower: evals scoring
taste coverage can't distinguish *production-emitted* from *declared* attrs.
**Fix:** annotate fixture provenance (synthetic/declared vs pipeline-emitted)
and note it in `match-eval` — don't prune.

## B. Dead channels — readers of attrs keys nothing produces

### B1. `fulfillmentPhysicalsFromAttrs` — 7 unproduced picks
`packages/core/src/domains/demand/service.ts:191-218`. Picks `stairs`,
`disassembles`, `fragility`, `loadingAccess`, `handoffSetting`,
`environmentExposure`, `takeAllRequired` — none in the 8-key attrs vocabulary.
Downstream `ports/fulfillment.ts` has scorer branches that can never fire on
catalog-projected listings: `stairsEffort` (0.08–0.18 weight), `accessEffort`,
`fragilityEffort`, `disassemblyEffort`, the `requires_stairs` blocker.
**Disposition:** dormant vocabulary, not dead-by-mistake — the §8 producer
pass / fulfillment extraction is the intended producer. Annotate as
queued-vocabulary or prune until a producer lands.

### B2. `taste-ledger.ts` dormant scalars
`taste-ledger.ts:81` `scalar("era_style", "eraStyle")`,
`scalar("brand", "brand")` — dead keys. Loop keys `style`, `craft`, `color`,
`silhouette`, `finish` (line 83) likewise unproduced today.
`STYLE_TAG_DIMENSIONS` (:54) lists `era_style`/`brand` as penalize dims that
can't match. Dormant-by-design (§8 taste spine) — annotate.

### B3. `demand-embeddings.ts:86` — dead facets
`facet("brand")`, `facet("eraStyle")` read never-present keys; embedding text
silently omits them. Harmless but invisible — annotate or drop.

### B4. `write-pass-shadow.ts` — stale exploratory tooling
`scripts/lane/write-pass-shadow.ts:56-168` measures `claims.must_go_by`
coverage — the claims namespace was cut. The script still runs on raw text
but its coverage categories describe a channel that no longer exists.
Reclassified on review: a shadow/prototype script, **not a production reader
of `listings.attrs`** — exploratory tooling, lower severity than B1–B3.
Annotate or retire.

## C. Stale documentation

### C1. `TASTE_MATCH_ENGINE.md:73` — "Already landed" lists removed fields
`completeness`, `pickupStyle`, `urgency`, `mustGoByAt`, `stairs`, `brand`,
`eraStyle`, `originalPriceCents` listed as landed contract fields — all since
removed. Fix to the actual inventory (the 4 groups × 8-attr vocabulary +
`itemType`/`canonicalCategory`/`subcategory`).

### C2. `TASTE_MATCH_ENGINE.md:249-250` — battery tables describe removed questions
Line 249 judgment row still shows `environment_exposure` as a live Choice and
cites "deterministic `pickupStyle`"; line 250 "Objective spine (~12)" lists
`completeness`/`pickupStyle`/`urgency`/`stairs`/`eraStyle`. Both describe the
pre-prune battery.

### C3. `catalog-review.ts:552` — unreachable "no channel" branch
`FIELD_SOURCE` now tags every live field; `skipped` is always empty. Harmless
defensive rendering — leave or remove.

## D. Cruft

- `jev-judge-model.test.ts` — `pickup_style` stub for a removed question
  (harmless; stubs ignore unasked keys).
- `docs/LEGACY_AUDIT.md` (this file) is the receipt — removed-field comment
  blocks in `jev-judge-model.ts` are all verified accurate post-fix.

## E. Documented legacy — alive deliberately, noted for the horizon

| Surface | Location | Status |
|---|---|---|
| `minEvidenceScore` + legacy scoring knobs | `service.ts:34,70-76` | Parseable for stored v1 policy rows; cleanup is a `configVersion: 2` bump |
| `legacyRankedCandidates` | `demand/service.ts:782` + call sites :832/:847/:884 | Intentional thin-slice fallback next to `assessWorth` — the *live* fallback |
| `scoreWantAgainstListing` | `demand/service.ts:247-273` | **Dead, not legacy** — zero call sites; its comment falsely claims it's the fallback |
| `evaluateListingAgainstWants` | `demand/service.ts:854-856` | **Dead wrapper** — one-line alias for `matchListingAgainstWants`, nothing calls it |
| `normalizedCategory` | `judge-model-port.ts:39` | Compat metadata; still written to verdicts + compared in golden receipts |
| `Tier1BatteryCoreAnswersSchema` | `judge-model-port.ts:53` | Pre-catalog battery shape; still live when `catalogExtractionEnabled=false` |
| `ORIGINAL_JUDGE_POLICY_V1_CONFIG` / `DEFAULT_JUDGE_POLICY_CONFIG` | `service.ts:53-64` | Documented anchor + compatibility alias |
| `itemTypeForLegacyCategory` | `golden-corpus.ts:24` | Deliberate fixture shim |
| `minKeeperConfidence: 0.68` | `service.ts:56` | Live — the known calibration blocker (§8 queue) |

## F. New-field wiring check — `paymentRequired` / `requires_payment` (+ `exchangeKind`/`barterAction` same pass)

Wired end-to-end in the same pass it was added: `Tier1BatteryAnswersSchema`
(:47) · `TypedJudgeAnswers.paymentRequired` (service.ts:225) · gate check
`requires_payment` routing through `exchangeAction` — `barter` → `barterAction`
(default `hold`), `payment`/`either` → `paymentRequiredAction` (v12: `reject`)
· `mergeTier1Answers` (:551) · `fixture-judge-model.ts:84,108` ·
`golden-corpus.ts:39` · `policy-lifecycle.ts` removable-key lists (both
knobs). `deterministicTypedAnswers` deliberately doesn't emit it (model-judgment
field; `undefined` → gate passes — safe direction). Companion verbatim fact
`paymentAskCents` (`extractTextFacts`) is receipt-side, correctly separate.
**Clean — the right way to add a field.**

## G. Verified clean (audited, no action)

- `packages/contracts/src/domains/catalog.ts` — pruned to the live vocabulary;
  `CatalogProjectionAttributesSchema` strict 8 keys; removed-field rejection
  test exists.
- `listing-state.ts` — namespaced write-pass document, no stale fields;
  `payment_ask_cents` wired to receipt path.
- `match-search.ts` — SQL reads `catalog_projection->'attrs'` keys that exist
  (`material`, `sizeClass`); `listings.attrs` read is the denormalized live
  column.
- `jev-judge-model.ts` — all removal comments accurate after the carry_crew
  fix; beam + gates + metering consistent.
- `world-drift.ts`, `calibration.ts`, `live-replay.ts`, `eval-corpus.ts`,
  `jev-battery-smoke.ts`, `golden-corpus.ts` — no stale field references.
- `ports/llm/index.ts` — minimal barrel, no dead exports.
- `agent-reads.ts`, `mcp/registry.ts` — `provenance` hits are user-correction
  provenance, unrelated domain.

## Disposition summary

| # | Item | Action |
|---|---|---|
| A1 | `renovation` key mismatch | **fix now** — one-line key change + test |
| A2 | eval corpus dead attrs | prune to live vocabulary |
| B1 | fulfillment picks | annotate dormant (producer-pass-owned) or prune |
| B2/B3 | ledger scalars + embedding facets | annotate dormant |
| B4 | write-pass-shadow | annotate or retire script |
| C1/C2 | TASTE doc stale inventories | **fix now** — doc must match contract |
| C3/D | unreachable branch + stale stub | opportunistic |
| E | documented legacy | leave; configVersion 2 is the horizon |

---

## H. Coverage audit — the fixable 40% (hand-written name duplicates)

A field's name is spelled out by hand in N places; nothing verifies the N
spellings agree. This is the structural cause of every crack in sections A–D.
Inventory of every duplicated name surface, who writes it, who reads it.

### H1. The `attrs` vocabulary — 1 writer, 7 readers, all string literals

**Writer (sole producer):** `catalog-projection.ts` `projectionAttributes` →
`writeCatalogProjection` (`sql-supply-repository.ts:228`) → `listings.attrs`
+ `catalog_projection` JSONB. Typed by `CatalogProjectionAttributesSchema`
(strict, 8 keys).

| Reader | Keys read (string literals) | Status |
|---|---|---|
| `taste-ledger.ts` `countableTags` (:67-87) | `itemType`§, `material`, `eraStyle`†, `brand`†, `style`†, `craft`†, `color`†, `silhouette`†, `finish`†, `cleanability`, **`renovation` (bug — emitted as `renovationEffort`)** | 2 live, 7 dormant, 1 wrong, 1 misplaced |
| `demand/service.ts` `fulfillmentPhysicalsFromAttrs` (:191-218) | `sizeClass`, `carryCrew`, `stairs`†, `cleanability`, `renovationEffort`, `disassembles`†, `fragility`†, `loadingAccess`†, `handoffSetting`†, `environmentExposure`†, `takeAllRequired`† | 4 live, 7 dormant — **also omits `weightClass`/`dimensionsCm` which `FulfillmentRequest.listingPhysicals` accepts (produced-but-unused, §N2)** |
| `demand-embeddings.ts` (:86) | `itemType`§, `subcategory`§, `brand`†, `eraStyle`†, `material` | 1 live, 2 dormant, 2 misplaced |
| `match-search.ts` SQL (:568-573, +`categoryPrefix`) | `canonicalCategory`, `material`, `sizeClass` | live |
| `agent-reads.ts` `catalogCardFields` (:84-98) | `canonicalCategory`, `subcategory`, `material`, `sizeClass`, `carryCrew`, `logisticsEffortScore` | live — **but copies only 3 of 8 attr keys while claiming "the same keys"; `quantityShape`, `weightClass`, `cleanability`, `renovationEffort`, `dimensionsCm` silently omitted** (either deliberate card scoping → fix the comment, or an omission) |
| `supply.ts:705` SQL | `canonicalCategory`, `subcategory` | live |
| `catalog-review.ts` `FIELD_SOURCE` (:537-541) | dotted leaf paths | live, hand-enumerated |

† = dormant queued vocabulary (§8 producer pass owns it) — annotate or prune.
§ = **misplaced** — a top-level `catalog_projection` field, not an `attrs`
key (`itemType`, `subcategory`); reading it from `attrs` silently misses.

### H2. Enumerated registration lists — every list that must be hand-synced

| List | Location | Covers | Drift risk |
|---|---|---|---|
| `QUESTION_GROUPS` | `catalog-review.ts` | battery keys → display group | mitigated: `ungrouped` fallback renders leftovers (user-added) |
| `strongKeeperAnswers` stubs | `jev-judge-model.test.ts` | battery keys → fake answers | **`requires_payment` missing already** (added same day); `pickup_style` stale stub still present — proves the class |
| `PRE_GATE_KEYS` / `isDecisionGate` | `catalog-review.ts` | gate keys → pre vs decision split | user fixed to open-world; still a second hand list that must equal `evaluatePreFilterGates`'s keys |
| Policy knob lifecycle | `service.ts` + `policy-lifecycle.ts` | each knob in ~5 places (type, zod, `decisionConfigJson`, parse, seed) + evals `REMOVABLE_KEYS` | every knob = 6 spellings |
| `["physical", "logistics"]` compare sections | `service.ts:962` golden harness | extraction sections | **gap found — see H3** |
| `FIELD_SOURCE` | `catalog-review.ts` | extraction leaf paths → channel tag | silently omits unlisted fields |
| Score label maps | `jev-judge-model.ts` `CLEANABILITY_LABELS`, `RENOVATION_LABELS`, `CONDITION_LABELS` | criterion stems in `TIER1_JEV_QUESTIONS` | label stems must match criteria text prefixes by hand — a criteria reword breaks `scoreLevel` silently |
| Allowed-value pick lists | `demand/service.ts:196-205` | contract enum options | literally re-types `CatalogSizeClassSchema.options` etc. as arrays — contract change = silent stale list |
| Physics vocabulary | 4 places | user-side physics | `fulfillment.ts` type unions + `TastePhysicsSchema` + verbatim doc string in `mcp/registry.ts:81` + **identical doc string** in `agent-chat/tools.ts:52` — 4 spellings, 2 of them free text |

### H3. New bugs found in this sweep

- **Golden extraction compare never checks `friction` or `risk`.**
  `expectedExtractionMismatches` (service.ts:945-971) loops only
  `["physical", "logistics"]` — and the `checked` flag (:948) ignores them
  too, so a fixture declaring only `expected.friction` reports
  `checked: false` and is skipped entirely. `cleanability`/
  `renovationEffort`/`risk` regressions are invisible to the golden corpus.
  Deeper (verified in review #2): `GoldenFixture.expected`
  (golden-fixture.ts:14-23) doesn't even *typewise* expose `friction`/`risk`
  — a fixture cannot declare the expectation at all, so the fix is a schema
  extension, not just a compare-loop line.
- **`requires_payment` unstubbed day-one.** `strongKeeperAnswers` doesn't
  stub the question added this session — the drift class in miniature:
  added everywhere except the enumerated stub list.
- **`catalogCardFields` subset vs claim.** Comment says "the same keys
  `catalog_projection`/`attrs` persist"; it carries **3 of 8 attr keys**
  (`material`, `sizeClass`, `carryCrew`) plus non-attrs projection keys.
  Either deliberate card scoping (then fix the comment) or silent omission.

### H4. Proposed single-source module

One file exporting the vocabulary everything else derives from — e.g.
`packages/contracts/src/domains/catalog-vocabulary.ts` (or a
`packages/core/src/domains/judge/vocabulary.ts` if it must stay core-side):

```ts
export const CATALOG_ATTR_KEYS = Object.keys(CatalogProjectionAttributesSchema.shape);
// readers: pick(attrs, key) typed as keyof CatalogProjectionAttributes —
// attrs["renovationEffort"] becomes attrs[K] where K is constrained.
export const PHYSICS_VOCAB = { vehicle: [...], carryCrew: [...], stairsTolerance: [...], ... };
// registry.ts/tools.ts doc strings: `.describe(\`physics keys: ${...}\`)` generated, not typed.
```

`fulfillmentPhysicalsFromAttrs` pick lists become
`pick("sizeClass", CatalogSizeClassSchema.options)` — contract is the enum
source, not a re-typed array.

### H5. Proposed coverage tests (one test file, every drift point)

`packages/core/src/domains/judge/coverage.test.ts` — each assertion is a
"forgot a spot" tripwire:

1. `QUESTION_GROUPS ∪ ungrouped` ⊇ `Object.keys(TIER1_JEV_QUESTIONS)` — and
   no group names a key the battery doesn't ask (catches stale entries too).
2. Every `TIER1_JEV_QUESTIONS` key appears in the test stub
   (`strongKeeperAnswers`) — catches the `requires_payment` day-one case.
3. `PRE_GATE_KEYS` === `evaluatePreFilterGates` key set (imported, not
   re-declared) — worksheet classification can't drift from the real gates.
4. Score label maps: each `*_LABELS` stem appears as a criterion prefix in
   the matching question's `criteria` — a criteria reword fails loudly.
5. `fulfillmentPhysicalsFromAttrs` pick keys ⊆ producer keys (attrs ∪
   declared-dormant list) — dormant picks get annotated in one place, and a
   new unproduced pick fails the test.
6. `FIELD_SOURCE` keys === extraction leaf paths (walk
   `Tier1CatalogExtractionSchema` shape).
7. Golden compare sections === `["physical","logistics","friction","risk"]`
   — the H3 bug as a permanent guard.
8. Policy knobs: `keyof JudgePolicyConfig` === zod schema keys ===
   `decisionConfigJson` keys — one knob, one list, three derivations.
9. `ITEM_*_OPTIONS` snapshot — a contract enum addition surfaces as a test
   diff requiring sign-off (new vocabulary reaches Jev deliberately).
10. `countableTags`/`demand-embeddings` read keys ⊆ attrs keys ∪ dormant
    list — the A1 `renovation` bug class, permanently wired off.

**Effort:** each assertion is 10–30 lines; the whole file is ~200 lines and
turns every future battery/field edit into "fail loudly at the forgotten
site" instead of "hide silently until the next audit."

---

## I. Simplification opportunities — generated plumbing over hand-written

The A–H findings share one root cause: mechanical mapping written out by
hand per layer. The fix that removes the bug *class* (not just the instances)
is deriving that plumbing from a spec. Ranked by leverage; the five-layer
pipeline itself (raw → mapped → merged → gated → projected) stays — it's the
auditability the product is built on. The simplification is generated +
typed plumbing, not fewer layers.

### I1. Field-spec table (highest leverage)

`mapAnswers` is ~90 lines of one sentence repeated: *gate `x_determinable`
→ if true pick from `x`'s enum, else report the catch-all into
`catalog.<section>.<field>`*. One row per field:

```ts
{ attr: "physical.sizeClass", question: "size_class", gate: "size_determinable", enum: CatalogSizeClassSchema }
```

…generates the companion noul, the choice question, the `mapAnswers`
mapping, the `FIELD_SOURCE` entry, and most H5 coverage assertions.
A field change becomes **one row, not ~15 edits** — the barter/exchangeKind
pass (8 files touched for one knob+field pair) is the proof of cost. This is
also what makes the ~50-question taste spine (§8) tractable: each spine dim
is a row, not a plumbing job.
**Scope caveat (on review):** the spec covers the ~75% uniform fields —
`mapAnswers` has genuinely bespoke cases (itemType's beam descent,
`exchangeKind`'s noul-gated mapping, image-precedence, the composite
confidence). Those need escape hatches, not rows — the table pays *because*
the spine is coming, not because `mapAnswers` is trivial.

### I2. Parse attrs at the boundary; carry typed objects inward

Cheapest crack-killer — the existing schema IS the single spelling.
`listingAttrsForListings` (match-search.ts:611-627) returns
`Record<string, unknown>`; return `CatalogProjectionAttributes` via one
`safeParse` at the read boundary. Then `countableTags`,
`fulfillmentPhysicalsFromAttrs`, `demand-embeddings`, `catalogCardFields`
all take typed objects — `attrs.renovation` becomes a compile error, not a
silent miss. Kills the entire A1/H1 bug class with zero new vocabulary.

### I3. Policy config — zod first, derive the rest

`JudgePolicyConfig` is a hand-written type; `JudgePolicyConfigJsonSchema`
hand-mirrors it; `decisionConfigJson` + `parseJudgePolicyConfig` are
symmetric hand-maps. Invert: write the zod schema once →
`type JudgePolicyConfig = z.infer<...>` → `schema.parse({configVersion,
...config})` replaces both direction maps. 5 touchpoints per knob → ~2.
(The `barterAction` addition — type, zod, serializer, parser, evals lists —
is the measured cost: 5 files for one enum knob.)

### I4. Small mechanical derivations

- `QUESTION_GROUPS`: a `group` tag on each question → `Object.groupBy`
  builds the groups; the existing `ungrouped` fallback covers strays.
- Score label maps (`CLEANABILITY_LABELS`, `RENOVATION_LABELS`,
  `CONDITION_LABELS`): keep the hand maps + the H5 tripwire (assert each
  stem appears in the criteria) — deriving labels from criteria *text*
  couples code to prose layout; a test catching desync is the safer middle
  (revised on review).
- Fixture defaults (`defaultAnswers`, `compromisedByInjectionAnswers`):
  generate from `Tier1BatteryAnswersSchema` (bools false, arrays empty,
  catalog empty) — fixtures stop drifting when fields are added.
- `fulfillmentPhysicalsFromAttrs` allowed-lists →
  `pick(key, CatalogXSchema.options)` — the contract enum is the list,
  not a re-typed array.

### I5. Structural — one attrs home

`listings.attrs` and `catalog_projection->'attrs'` are two spellings of the
same data written together (`sql-supply-repository.ts:228-229`). A Postgres
generated column (`attrs := catalog_projection->'attrs'`) or an expression
GIN index gives one home. Migration cost, deferred — but removes a second
spelling of the vocabulary.

### Priority order

1. **I2 + I4** — cheap hours; kill most of the bug class immediately.
2. **I1** — the real unlock; lands before/with the taste-spine expansion,
   which is exactly when row-per-field pays.
3. **I3, I5** — independent cleanups whenever convenient.

### I6. What the simplifications let us delete

The payoff isn't abstract — each item retires concrete code and, more
importantly, retires the *audit items themselves*.

**I2 (boundary-typed attrs) deletes:**
- Every string-literal attr read: `countableTags`'s key list,
  `fulfillmentPhysicalsFromAttrs`'s 11 `pick()` calls, `demand-embeddings`'
  `facet()` literals, `catalogCardFields`'s `copy()` calls.
- The dormant-key question resolves itself: reads of unproduced keys
  (`eraStyle`, `brand`, `stairs`, `fragility`…) become **compile errors**,
  forcing the prune-or-produce decision at edit time — audit items B1–B3
  close by compiler, not annotation.
- `match-search.ts`/`supply.ts` JSONB string paths stay stringly (SQL
  boundary) — but they're the *only* spelling left, making them the
  findable place.

**I1 (field-spec table) deletes:**
- ~90 lines of `mapAnswers` plumbing — the `determinable()` gates,
  `pickEnumHonest` call sites, per-section assembly.
- `QUESTION_GROUPS` + `FIELD_SOURCE` + the label↔criteria sync — all
  generated from the spec; the `ungrouped` fallback becomes redundant.
- Most of H5's coverage tests — when lists are *generated* there's nothing
  to keep in sync; coverage testing shrinks to "is the spec well-formed."
- `catalog-review.ts`'s dead `no channel` branch.
- The field lifecycle itself: ~15 touchpoints → **~3** (spec row, contract
  schema field if new, policy knob if gated). Question removal = delete
  row; every removed-question comment trail in `TIER1_JEV_QUESTIONS`
  disappears because questions stop being hand-edited code.
- Doc staleness C1/C2 gets a source of truth: the spec table IS the
  battery inventory TASTE_MATCH_ENGINE's tables describe.

**I3 (zod-first policy) deletes:**
- The hand-written `JudgePolicyConfig` type → `z.infer`.
- `decisionConfigJson` + `parseJudgePolicyConfig`'s two symmetric maps →
  schema round-trip; comments move to `.describe()`.
- `policy-lifecycle.ts`'s `REMOVABLE_KEYS`/`NEW_KEYS`/`ENUM_VALUES` hand
  lists → derived from schema keys/enum members. A `barterAction`-style
  addition drops from 5 files to 1–2.

**I4 (derivations) deletes:**
- `CLEANABILITY_LABELS` / `RENOVATION_LABELS` / `CONDITION_LABELS` hand
  maps — derived from criteria text.
- Hand-written fixture defaults — generated from the schema; the
  `requires_payment`-unstubbed class dies with them.
- Re-typed allowed-value arrays in `fulfillmentPhysicalsFromAttrs`.

**I5 (one attrs home) deletes:**
- The dual write at `sql-supply-repository.ts:228-229` and any future
  drift between the two spellings.

**Net effect:** the A1/H1 bug class is enforced by the compiler; B-class
dormant channels either get declared in the spec (visible, one place) or
deleted; H2's nine hand-synced lists collapse to ~2 (SQL JSONB paths +
policy schema); H5's test file exists mostly to check spec well-formedness
instead of cross-file drift; and the next `exchangeKind`-sized change is a
~3-file edit instead of an 8-file pass.

---

## J. Session review — `feature/judge-catalog-m1` judge pipeline pass

Assessment of the session's landed changes; methodology is right
(live-verify each edit on the triggering listing), findings below are the
open risks.

**Verified good:** `provenance.brand` cut (−189 lines, span-pick machinery —
correctly ruled verbatim extraction as producer-phase work, not archaeology);
`live_animal` stale-policy catch (stored v9 `"reject"` silently overriding
the code's evolved metadata-flag default — fixed through the lifecycle, not
code); scam noul rescoping (**scam ≠ not-free** — malice-only criteria,
`requires_payment` owns the demand); `requires_payment`/`exchangeKind`
layering (noul judges demand, verbatim regex captures `$`, choice classifies
kind, policy assigns consequence — each layer doing its own job);
`ungrouped` + `isDecisionGate` worksheet fixes (the asked-but-hidden class
closed); physics vocab synced across `TastePhysicsSchema`/registry/tools.

### J1. `minKeeperConfidence: 0.68` survived v12 unexamined — re-derive

Every v12 knob was re-evaluated except this one — set *before* the
companion-noul reshaping, when catch-all options drained probability mass
from real answers. The landscape it was tuned against no longer exists.
**Action:** fresh `catalog-review --anatomy` pass; re-derive the threshold
against the reshaped distributions before it silently mis-gates again.

### J2. Trigger listings not pinned — criteria narrowing can regress invisibly

`scam_or_commercial` 0.90→0.07 and `requires_payment` 0.25→0.95 were
narrowed on single live examples (Duke rehome, RV trade). Neither listing
is a golden fixture (verified: no `duke`/`rehome`/`rv`/`trade` entries in
`golden-corpus*.ts`) — the corpus repins happened without pinning the
evidence that motivated the change. The next criteria edit can regress both
invisibly. **Action:** add the triggering listings as fixtures.

### J3. Friction/risk blind spot during heavy repinning

H3's bug is load-bearing right now: `expectedExtractionMismatches` compares
only `physical`/`logistics` — the session's corpus repins **cannot see**
`cleanability`/`renovationEffort`/`risk` regressions. Half the extraction
is unverifiable exactly when it's being changed most.
**Action:** fix the section list to `["physical","logistics","friction","risk"]`
+ include them in `checked` (one-line each) before further repins.

### J4. `missingPhotoAction=reject` — unmeasured supply cost

v12 carries it (v7-era; V1 anchor says `needs_review`). Defensible as
spend-shaping — photo-less listings can't reach keeper anyway — but
aggressive if external ingest has a real no-photo fraction.
**Action:** measure the % of ingested listings lacking photos; if >10–15%,
`reject` discards confirmable supply and `needs_review` is the honest
consequence.

### J5. Small drifts

- ~~`packages/core/probe-payment.mts`~~ — **deleted, resolved** (review #2).
- ~~§F predates `exchange_kind`/`barterAction`/v12~~ — **fixed**: §F now
  covers the full `exchangeAction` routing; both knobs verified in
  `policy-lifecycle` key lists. `exchange_kind` work is committed on
  `feature/judge-catalog-m1` (`cdc96f5`), not an uncommitted experiment.
- `paymentAskCents` correctly stays money-only (verbatim `$`) while the
  demand predicate widened to any exchange — fact/judgment boundary held;
  note the name now describes a subset of what `exchange_kind` classifies.

### J6. Open calls the session left (by design)

- `barterAction=hold` parks trade listings in review until the UI consumes
  the flag — the stated plan (flip to `ignore` + serve-time filter) is
  correct ordering: metadata flag first, consequence decision when the
  consumer exists.
- `missingPhotoAction=reject` (J4) — pending the measurement.

---

## K. Review-of-review (2026-12-10)

The audit itself was reviewed end-to-end; corrections folded back inline:

- **A2 reframed** — corpus `eraStyle`/`brand` attrs are deliberate (the open
  surface simulating future declared/produced writers); fix is provenance
  annotation, not pruning.
- **I1 scoped** — the spec table covers the ~75% uniform fields; beam
  descent, `exchangeKind` gating, image-precedence, and composite confidence
  are bespoke cases needing escape hatches.
- **I4 revised** — label maps stay hand-written; the H5 stem-in-criteria
  tripwire guards desync instead of deriving labels from prose.
- **§F completed** — `exchangeKind`/`barterAction` added (same pass, also
  fully wired).
- **H1 count corrected** — `catalogCardFields` copies 3 of 8 attr keys, not
  5 (projection keys aren't attr keys).

**Sequencing agreed in review:** Now — A1 fix + test · H3 friction/risk
compare · stub `requires_payment`/`exchange_kind` + drop `pickup_style` ·
resolve `catalogCardFields` comment-vs-scope. Next — I2 typed boundary ·
H5 coverage file. Later — I1 with the taste spine · I3 whenever · I5 deferred.

---

## L. Sequencing vs the Workflow SDK migration

The pipeline migration onto durable workflows (ARCHITECTURE's declared
orchestrator end-state; post-Wave-3 note in ARCHITECTURE.md:32) is the
right *occasion* to do most of this cleanup — the pipeline gets opened once
and the cracks get fixed while it's open. The ordering is:

**Gate (before migration starts):**

- **A1** — fix `renovation` → `renovationEffort` + test. Migrating with this
  broken risks baking the silent miss into repins.
- **H3** — add `friction` + `risk` to `expectedExtractionMismatches`. You
  cannot verify a migration preserved behavior when the golden harness is
  blind to half the extraction. Fix the measuring instrument before moving
  the machine.
- **H3 stubs** — add `requires_payment`/`exchange_kind` to
  `strongKeeperAnswers`, drop `pickup_style`. These fixtures are what
  migration tests lean on.
- **B1–B3 decision** — annotate or prune the dormant attr readers *before*
  they get wrapped into steps. Do not migrate dead channels: annotate
  dormant-as-future-producer, prune dead. The typed boundary (I2) resolves
  this at compile time either way.
- **catalogCardFields** — resolve comment-vs-scope.

**During migration (the safety net for the move):**

- **I2** — typed attrs at the `listingAttrsForListings` boundary. The
  migration touches every reader as it re-plumbs into steps; boundary-typing
  first means the compiler flags every missed wire in the new shape.
- **H5** — coverage test file. This is what proves the re-plumbed pipeline
  registered everything it had before; highest value exactly at migration
  time.

**After / unchanged:**

- **I1** spec table — with the taste-spine expansion (unchanged).
- **I3** policy-config inversion — whenever convenient.
- **I5** attrs single-home — deferred (migration cost, low urgency).
- **J-queue items** — `minKeeperConfidence` re-derive, trigger-listing
  fixtures, no-photo fraction — independent of the migration; calibration,
  not plumbing.

**Not gates:** the audit is not a blocker on workflow migration as a whole
— only the Gate tier above. Everything else benefits from being done *in*
the migration rather than before it.

---

## M. Config & version debt — the "carrying old configs" inventory

Survey of what old configs/versions the system still carries, and the
designed exit.

### M1. `judge_policies` rows accumulate — no retention

`packages/db/src/schema/judge.ts` — status enum `DRAFT | EVALUATING |
PROMOTED | REJECTED | ROLLED_BACK`; unique index enforces one PROMOTED per
domain, but **terminal rows and abandoned drafts never get pruned**. The
abandoned v2 DRAFT this session was deleted by hand. Only unbounded
accumulator in the list.

**Propagation hazard:** `packages/evals/src/policy-lifecycle.ts:147`
patches forward by copying keys — a dead key in a stored row rides into
every future version until deleted via empty-patch value (`minEvidenceScore=`).
v9's stale `liveAnimalAction:"reject"` survived exactly this way, silently
overriding evolved code (§J verified-good #2).

### M2. Compat carriers in code

| Item | Sites | Note |
|---|---|---|
| `minEvidenceScore` | type :35 · anchor :58 · schema :75 · serialize :89 · parse :135 | Parsed-but-ignored for stored v1 rows; **`decisionConfigJson` still writes it into new rows** — propagating, not just readable |
| `Tier1BatteryCoreAnswersSchema` | judge-model-port.ts:55 · fixture-judge-model.ts:57 | pre-catalog battery shape for backward reads |
| `normalizedCategory` | service.ts :554 emit · :978 golden-compare | half-alive: written + compared, superseded by `itemType` |
| `legacyRankedCandidates` | demand/service.ts:782 + call sites :832/:847/:884 | intentional thin-slice fallback scorer |
| `DEFAULT_JUDGE_POLICY_CONFIG` | service.ts:65 | pure alias for `ORIGINAL_JUDGE_POLICY_V1_CONFIG` |
| `JUDGE_POLICY_CONFIG_VERSION = 1` | service.ts:67 | mechanism exists, **never bumped** |

### M3. The exit — one `configVersion: 2` bump

1. Bump `JUDGE_POLICY_CONFIG_VERSION` → drop `minEvidenceScore` (and any
   other dead knobs) from the zod schema; stored v1 rows migrate via
   empty-patch deletes or read through a compat shim.
2. Then delete: `Tier1BatteryCoreAnswersSchema`, `DEFAULT_*` alias,
   `normalizedCategory` write+golden-compare, `legacyRankedCandidates`.
3. Add retention on `judge_policies`: prune `REJECTED`/`ROLLED_BACK`/stale
   `DRAFT` rows beyond a kept window.

Sequencing: independent of the workflow migration; pairs naturally with
I3 (zod-first policy config) — doing I3 makes the v2 bump nearly free.

---

## N. Review-of-review #2 (2026-12-10) — corrections + two missed finding classes

An independent re-audit verified every headline claim and contested several
counts/details. Verified here against code before folding in.

### Corrections applied

- **H1 counts** — `itemType`/`subcategory` are top-level `catalog_projection`
  fields, not `attrs` keys: reclassified as "misplaced" (§ marker), fixing
  taste-ledger to 2 live / 7 dormant / 1 wrong / 1 misplaced and embeddings
  to 1 live / 2 dormant / 2 misplaced.
- **H3 count contradiction** — H3 said "5 of 8" while H1/§K said 3 of 8;
  H3 corrected to 3-of-8-attr-keys. (The audit doc itself exhibited the
  hand-duplicated-count bug class it diagnoses.)
- **§E scorer row split** — `scoreWantAgainstListing` (demand/service.ts:247)
  is **dead** (zero call sites), its comment falsely claiming it's the
  fallback; `legacyRankedCandidates` is the actual live fallback. Added
  `evaluateListingAgainstWants` (:854) — dead one-line wrapper.
- **B4 reclassified** — `write-pass-shadow.ts` is exploratory shadow
  tooling, not a production reader; lower severity.
- **J5 resolved** — `probe-payment.mts` deleted; `exchange_kind` committed
  (`cdc96f5`), not an experiment.
- **Golden gap deepened** — `GoldenFixture.expected` doesn't typewise
  expose `friction`/`risk` at all; the fix needs a schema extension.

### N1. NEW finding class missed: produced-but-unused attrs

The audit audited readers-of-unproduced keys; it missed the mirror class.
Three of the eight live attrs have **no runtime consumer** outside
judge/extraction/tests: `dimensionsCm`, `quantityShape`, `weightClass`.
Concrete omission: `FulfillmentRequest.listingPhysicals` accepts
`weightClass` + `dimensionsCm` (ports/fulfillment.ts:17-33) but
`fulfillmentPhysicalsFromAttrs` never populates them — the fulfillment
scorer can't see weight/dimensions despite the data being produced.
**Fix:** populate them (cheap, revives real signal) or decide the fields
are write-only provenance.

### N2. NEW finding: all stored dev projections are legacy-shape

Dev DB (independent measurement): 2,572 `catalog_projection` rows, **all**
carry `value.scarcityClass` — a field with **zero code references**; the
strict `CatalogValueProjectionSchema` (only `logisticsEffortScore` +
`freshnessHeatScore`) would reject every stored row on revalidation.
Context: dev DB appears frozen pre-cleanup (max `listings.updated_at`
2026-12-08 vs pruning 2026-12-10), so this doesn't prove the current writer
is bad — it means **the stored corpus is entirely legacy-shape until
rejudged/backfilled**. Same for `attrs`: 1,423/1,658 active rows carry
removed keys (`urgency` 1,396, `pickupStyle` 1,379, `completeness` 1,202);
new friction keys (`cleanability`/`renovationEffort`/`weightClass`) = 0 —
evidence re-judging hasn't run, not that the producer is broken.
**Consequence for B1–B3:** dormant readers aren't reading nothing — they're
reading *stale legacy data*, which is arguably worse (plausible-looking
outdated values). Also: promoted v12 has zero verdict rows in dev yet.
**Action:** a re-judge/backfill pass is a prerequisite for any
attrs-dependent eval to mean anything on dev data.

### N3. J4 data point

Dev photo coverage measured: 7.6% of all / 7.9% of active listings have no
photo (143 active) — below the audit's 10–15% caution threshold. Doesn't
settle `missingPhotoAction=reject`, but the no-photo fraction is not
catastrophic on current dev data.
