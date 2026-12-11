# Taxonomy Coverage — Broadening the Canonical Set

**Status:** proposal — taxonomy-gap recommendation from the Jev battery review · 2026-12-11
**Tier:** `docs/` — narrative & proposal. Canonical contracts (`packages/contracts/src/domains/catalog.ts`) win on conflict until amended by a standalone contract PR.

## Finding

`CatalogCanonicalCategorySchema` is furniture/home-goods-centric: 11 real branches + `miscellaneous`. Identifiable items outside the verticals force-fit into near branches or drop to `miscellaneous`. Measured on the 22-listing dev review corpus (`artifacts/battery-review-dev.json`):

| Listing | Landed | Runner-up | Read |
|---|---|---|---|
| ProForm rower | `miscellaneous` | `appliance` | No fitness canonical exists |
| Airsoft replica | `miscellaneous` | `electronics` | Same gap |
| Wurlitzer piano | `home_goods.decor` | `electronics` | **Misfiling** — "decorative object" is wrong, not just absent |
| Donovan McNabb bobblehead | `home_goods.decor` | `baby_kids` | Defensible, but no collectibles home |
| Kids bike | `baby_kids.toys` | `outdoor` | Audience-vs-domain boundary |

JEV audit §5 records the same pattern ("taxonomy-boundary cases — the runner-up preserves the true read"). The gaps are systematic, not noise.

## Framing: coverage, not eBay-depth

The goal worth copying from eBay/Amazon is that **every identifiable item has a home** — not their tree size. eBay's ~16k-leaf taxonomy is a seller self-selection surface for paid inventory; ours is a calibrated classifier vocabulary where every canonical is an `item_kind` option Jev must distribute probability mass across. eBay-depth would *hurt* accuracy: more options, more dilution, more boundary confusion. Two load-bearing differences:

- **Facets already absorb the long tail.** `audience_*` (pet, senior, collector, professional, teen), `room_context` (hobby_creative, garage_workshop), `utility_dependent`/`consumable_supply`, and `requires` tags carry item identity that a deep tree would have to encode. A dog crate is findable via `audiencePet` regardless of canonical — the taxonomy doesn't need a `pets` branch for the match engine to serve it.
- **Calibration cost per canonical is real.** Each added branch spends `item_kind` probability mass + an `ITEM_KIND_DESCRIPTIONS` criterion + beam-descent candidates. Canonicals are added on corpus evidence (`plants_garden` precedent: "plants are pretty popular"), not completeness aesthetics.

Target: a corpus-covering set around ~18–20 canonicals — enough that `miscellaneous` means "genuinely unclassifiable," not "gap."

## Proposed additions (evidence-ranked)

| Canonical | Leaves (draft) | Evidence / boundary notes |
|---|---|---|
| `music` | `instrument`, `pro_audio`, `media`?, `accessories`, `other` | Piano precedent. Boundary vs `electronics.audio`: playback/listening gear stays electronics, performance/creation gear is music. |
| `sports_fitness` | `exercise_machine`, `weights_gym`, `sporting_goods`, `camping_outdoors`?, `other` | Rower + airsoft precedents — both landed `miscellaneous` today. **Absorbs `outdoor.sports`** (location axis shouldn't own a domain; migration note below). |
| `media_books` | `books`, `video_games`, `movies_music_media`, `puzzles_games`, `other` | Books/DVDs/games are a CL-free staple with zero leaves today. Absorbs music `media` if that leaf is thin. |
| `clothing_accessories` | `clothing_lot`, `shoes`, `bags`, `jewelry_watches`, `other` | `baby_kids.clothing_lot` is kids-only; adult clothing has no home. |
| `collectibles_hobby` | `memorabilia`, `art_craft_supplies`, `collectibles`, `other` | Bobblehead precedent + existing `audience_collector` facet + `hobby_creative` room. |
| `pet_supplies` | `habitat`, `gear`, `supplies`, `other` | `audience_pet` facet already fires on these; a canonical gives them a projection home. |
| `vehicles_parts` | `parts`, `accessories`, `racks_carriers`, `other` | Car parts/tires are CL-free regulars; today split between `materials.scrap` and `miscellaneous`. |
| `health_mobility` | `mobility_aid`, `medical_equipment`, `other` | `audience_senior` precedent; walkers/shower chairs/hospital beds recur on CL free. |
| `office_business` | `office_equipment`, `supplies`, `other` | Optional — filing cabinets already land `furniture.storage.cabinet`; defer unless corpus shows volume. |

Deliberately **not** added: `food` (the expired-pantry case is handled by `past_usable_life` → concern gate, and fresh-food classification has no policy consumer), `services` (not an item — `item_identifiable` already rejects), deeper `furniture` splits.

### Migration notes

- **`outdoor.sports` → `sports_fitness.sporting_goods`**: the only leaf that moves. Existing corpus rows keep stale `itemType` strings until re-judged — the plan-22 flag/recompute path (`recompute: true`) is the vehicle.
- **`outdoor` re-scopes** to yard/garage/patio/tools/bike/garden — bikes stay (transport gear, observed volume), sporting goods leaves.
- **`baby_kids` keeps `toys`/`clothing_lot`** — kid-scoped. Adult games migrate to `media_books.puzzles_games` only via new classifications, no backfill.

## Supporting instrumentation: `miscellaneous` fallback reason

`miscellaneous` conflates three outcomes: `item_identifiable` gate-failed, honesty-floor coin-flip, and true taxonomy gap. Raw answers preserve which; the projection flattens it. Persist the reason in evidence (`miscellaneousReason: unidentifiable | low_confidence | no_branch`, derived in `mapAnswers`) so coverage becomes a measurable corpus signal — a `no_branch` rate is the coverage KPI that justifies or vetoes each proposed canonical above. No contract surface needed if it lives in `structuredAttributesJson`/evidence first.

## Execution path

1. **Census** — dev-corpus query: `itemType = 'miscellaneous'` + `secondaryKinds` distribution + keyword sweeps (`guitar|piano|drum|violin|synth`, `treadmill|weights|kayak|ski`, `books|dvd|lego|pokemon`, `clothes|jacket|shoes`, `crate|aquarium|leash`, `tires|rims|bumper`, `walker|wheelchair`). This turns the table above from estimated to measured — drop any canonical under ~1–2% of corpus.
2. **`miscellaneousReason` lands first** (tiny, no contract) — it is the instrument that measures steps 1 and 5.
3. **Contract PR** — enum + `CatalogTaxonomy` additions in one standalone PR (frozen boundary); `ITEM_KIND_DESCRIPTIONS`/`SUBTYPE_DESCRIPTIONS` criteria in the follow-on battery PR.
4. **Battery A/B** — review run before/after on the live corpus; confirm gap listings leave `miscellaneous`/forced fits without regression on the flag-rate baseline (~7–8% at N=411).
5. **Backfill** — re-judge `miscellaneous` + flagged rows under new policy (`recompute: true`, plan-22 path).

## What this does NOT do

- No third taxonomy level — `canonical.subcategory` stays two-hop; eBay-style depth lives in `vibeTags`/`requires` open tags and desire matching instead.
- No canonical-per-vertical guarantee — facets + embeddings carry the tail; `miscellaneous` remains a legitimate answer for genuinely novel supply.
- No auto-expansion — canonicals are contract changes + calibration events, each gated on corpus evidence.
