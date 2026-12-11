# Plan 23 — Taxonomy coverage: close the canonical gaps, make `miscellaneous` measurable

**Status:** DRAFT — proposed 2026-12-11 · owned by `docs/TASTE_MATCH_ENGINE.md` §8 queue (add the line item on execution). Design rationale: `docs/TAXONOMY_COVERAGE.md`.
**Single source of truth:** this file + `docs/TAXONOMY_COVERAGE.md` (canonical set, leaf drafts, philosophy). Where silent: `ARCHITECTURE.md`, `BUILD_PLAN.md`, `AGENTS.md`.
**Ownership:** `packages/contracts/src/domains/catalog.ts` + `catalog.test.ts` (**Phase-2 standalone contract PR only — nothing else may touch `packages/contracts/**`**) · `packages/core/src/ports/llm/jev-judge-model.ts` + `jev-judge-model.test.ts` · `packages/core/src/ports/llm/judge-model-port.ts` (evidence schema, additive) · `packages/core/src/domains/supply/craigslist-poll.ts` + `apps/actors/src/craigslist.ts` (raw-category regexes) · `apps/api/src/agent-chat/tools.ts` + `apps/api/src/mcp/registry.ts` (vocab example text only) · `apps/mobile/src/components/pages/finds/FindsPage.tsx` (`categoryChips` list only) · `scripts/lane/taxonomy-census.ts` (new) · `scripts/lane/` conventions per `script-lane.js` · `docs/TASTE_MATCH_ENGINE.md` §8 (queue line).
**Coordination (read-only):** `domains/judge/service.ts` (`judgeListing` `recompute:true` path — reuse, do not fork) · `domains/judge/flags.ts` + `scripts/lane/flag-queue.ts` (resolve/backfill machinery) · `read-models/match-search.ts` · `domains/demand/taste-ledger.ts` · `domains/judge/desire-sweep.ts` · `domains/judge/catalog-projection.ts`.
**Frozen — do NOT touch:** `packages/contracts/**` outside the Phase-2 PR, `packages/db/src/schema/index.ts`, `apps/api/src/routes/index.ts`, `pnpm-lock.yaml`. **No SQL migrations anywhere in this plan** — `listings.canonical_category`/`subcategory` are `text` columns; enum widening needs zero schema movement and no `db:push`.

---

## 1. Thesis & motivating evidence

The taxonomy is furniture/home-goods-centric (11 canonicals + `miscellaneous`). Identifiable items outside those verticals force-fit or fall to `miscellaneous`, and `miscellaneous` conflates three different outcomes (gate-failed, coin-flip, true gap), so coverage is currently unmeasurable from projections.

Measured on the 22-listing dev review corpus (`artifacts/battery-review-dev.json`): rower → `miscellaneous`+`appliance`, airsoft → `miscellaneous`+`electronics`, **Wurlitzer piano → `home_goods.decor`** (a real misfiling, not just an absent branch), bobblehead → `decor`+`baby_kids`, kids bike → `baby_kids.toys`+`outdoor`. The plan-22 motivating bug ("Triumph Speed Triple" → `outdoor.bike`, no motorcycle bucket) is the same class. JEV audit §5 names it: "taxonomy-boundary cases — the runner-up preserves the true read."

**Goal is coverage, not eBay-depth.** Every canonical is an `item_kind` option Jev must distribute probability mass over — option count is a calibration cost, so canonicals are added on corpus evidence (`plants_garden` precedent), and the facets (`audience_*`, `room_context`, `requires` tags) keep carrying the tail. `miscellaneous` stays a legitimate answer.

## 2. Phase 0 — Corpus census (evidence gate, no contract)

`scripts/lane/taxonomy-census.ts` (new, `script-lane.js` conventions, dev-default/`--prod` explicit, `--json`):

1. Distribution of `canonical_category`/`subcategory`/`itemType` across ACTIVE listings — measure the `miscellaneous` rate directly.
2. `secondaryKinds` frequency from `attrs`/`structuredAttributesJson` — where the model's runner-up mass concentrates is the gap map.
3. Keyword sweeps per candidate vertical (`guitar|piano|drum|violin|synth|amp`, `treadmill|weights|kayak|ski|rower`, `books|dvd|lego|pokemon`, `clothes|jacket|shoes`, `crate|aquarium|leash`, `tires|rims|bumper|motorcycle`, `walker|wheelchair`) — count + landed itemType per hit.
4. `listing_flags` scan for `missing_canonical`/`wrong_category` notes naming verticals.

**Output:** a markdown table — per candidate canonical: corpus hit count, % of ACTIVE listings, current misfile destination. **Decision rule: a canonical ships in Phase 2 only if ≥ ~1–2% of corpus or ≥ a handful of flags name it.** Everything else stays facet-carried. This step's output amends `docs/TAXONOMY_COVERAGE.md`'s table before Phase 2 — the leaf list is a draft until measured.

## 3. Phase 1 — `miscellaneousReason` (small PR, no contract)

`mapAnswers` already knows *why* a listing landed `miscellaneous`; it just doesn't persist the reason. Derive and emit on evidence (`Tier1BatteryAnswers` evidence shape in `judge-model-port.ts`, additive field — the evidence namespace lives in core, not contracts):

- `unidentifiable` — `item_identifiable` false AND no confident `photo_item_kind` (nothing offered / unparseable).
- `low_confidence` — identifiable, but the pick failed `choiceConfident` (honest coin-flip).
- `no_branch` — identifiable + confident pick never cleared, or confident mass spread thin across branches (true taxonomy gap — **the coverage KPI**).

Consumers: census script (gap rate), flag triage (`no_branch` rows are the review queue's highest-signal slice), TASTE_MATCH_ENGINE §8 reporting. Stays in evidence/`structuredAttributesJson` — promote to `attrs` only if a retrieval consumer emerges.

## 4. Phase 2 — Contract PR (standalone, frozen boundary)

One PR, one file family: `packages/contracts/src/domains/catalog.ts` + `catalog.test.ts`. Nothing else changes — this is deliberately boring so the review surface is the enum itself.

- `CatalogCanonicalCategorySchema` += census-approved canonicals (draft set in `docs/TAXONOMY_COVERAGE.md` §"Proposed additions": `music`, `sports_fitness`, `media_books`, `clothing_accessories`, `collectibles_hobby`, `pet_supplies`, `vehicles_parts`, `health_mobility` — final list comes from Phase 0, expected subset not the full eight).
- `CatalogSubcategorySchema` + `CatalogItemTypeSchema` += the leaves (`canonical.leaf` paths).
- `CatalogTaxonomy` += one entry per new canonical — the `satisfies Record<CatalogCanonicalCategory, …>` makes a missing key a type error; nothing partial compiles.
- **Migration decision required at PR time:** whether `outdoor.sports` moves to `sports_fitness.sporting_goods` (recommended — the location axis shouldn't own a domain; stored `itemType` strings go stale but stay valid enum members if `sports` leaf is retained as deprecated, or become unmappable if removed — decide removal vs alias explicitly, stale rows get re-judged in Phase 5).
- `miscellaneous` untouched; `classifyCatalogItemType`/`CatalogProjectionSchema.superRefine` derive free.

## 5. Phase 3 — Battery + surface updates (feature PR)

- `ITEM_KIND_DESCRIPTIONS` += per-canonical criteria carrying the subtree + contrastive boundaries (`music` vs `electronics.audio`: playback gear stays electronics, performance/creation gear is music; `sports_fitness` vs `outdoor`: exercise machines and sporting goods leave the yard axis).
- `SUBTYPE_DESCRIPTIONS` += one line per new leaf.
- Beam descent, `subtypeKey`, `ITEM_KIND_OPTIONS` derive from the enums — zero code-path changes.
- **Stale vocab fix (scar):** `browse_inventory`/`declare_want` `.describe()` text in `agent-chat/tools.ts` and `mcp/registry.ts` cites `tools_diy` — a canonical that has never existed. Refresh example lists to real canonicals.
- Ingest raw-category regexes (`craigslist-poll.ts`, `apps/actors/src/craigslist.ts`): add keyword rules per new canonical — the motorcycle→`baby-kids` false-positive class is why these stay narrow (`\bmotorcycle\b`, not `\bbike\b`).
- `FindsPage.tsx` `categoryChips`: add chips for shipped canonicals — product call per chip (rail is already crowded; prefix semantics make each chip free server-side).

## 6. Phase 4 — Live A/B (the honest gate)

`catalog-review.ts` + battery-variant runs on the dev corpus before/after Phase 3:

- Gap listings from the census leave `miscellaneous`/forced fits — cite per-listing before→after.
- No regression on the ~7–8% flag-rate baseline (411-listing audited floor).
- `item_kind` top-prob distribution: widening options shouldn't measurably dilute confidence on existing canonicals — report mean picked-P delta.

## 7. Phase 5 — Backfill & flag closure

- Re-judge `miscellaneous` + `no_branch` + flagged rows under the new policy — `judgeListing(listing, { recompute: true })` via the existing sweep/`rejudge-catalog-projections.ts` path; **no bulk UPDATE of `canonical_category`** — the projection is written by the judge, not hand-edited (plan-22 §6 rule 5).
- Resolve open `missing_canonical` flags; `diffSummary` diffs are labeled calibration evidence (the §8 floor's scarcest resource).
- Queue line in TASTE_MATCH_ENGINE §8 marked landed with the measured before/after coverage numbers.

## 8. Non-goals

- No third taxonomy level; depth lives in `vibeTags`/`requires` open tags + embeddings.
- No `food`/`services` canonicals (`past_usable_life`/`item_identifiable` own those verdicts).
- No auto-expansion machinery — every canonical is a contract change gated on census evidence.
- No mobile taxonomy picker rework — chips are a product decision per-add, prefix semantics carry the rest.

## 9. Verification contract (paste real output per PR)

- Phase 0: census `--json` output committed to `artifacts/`; decision-rule table quoted in the Phase-2 PR body.
- Phase 2: `pnpm check:types` clean across all 11 packages; `catalog.test.ts` extended (taxonomy `satisfies` completeness, `classifyCatalogItemType` round-trip on every new leaf).
- Phase 3: `pnpm test:unit` green incl. `jev-judge-model.test.ts` (descriptions shape, misc-reason mapping); `pnpm check:boundaries`.
- Phase 4: `artifacts/battery-review-*` before/after diffs — flag rate, picked-P delta, per-listing reclassifications named.
- Phase 5: flag-queue `--json` receipts + `resolution_json.diffSummary` counts.
- **Not in scope for any PR:** `pnpm db:push:*` (no schema change exists), EAS builds, prod lane.
