# JEV Battery → UI Surface (backlog)

**Status: ideas only — nothing here is scheduled.** Created 2026-12-12 after the functional-split graduation + pull-escalation launch. Every entry maps a judge signal that already lands in `listings.attrs` / `structuredAttributesJson` to a concrete UI/UX use. When a feature ships, delete its row — this doc should shrink, not grow.

Signal keys below refer to `verdict.structuredAttributesJson` namespaces (`fulfillment`, `evidence`, `audience`, `presentation`, `frictionSignals`, `catalogExtraction`) and `attrs` on the listing.

---

## 1. Listing detail — the "what the ad doesn't say" layer

| feature | signal | use |
|---|---|---|
| **Dig-deeper affordance** | `attrs.infoGaps` (projected 2026-12-12) | Non-empty → show "the ad doesn't say" chip; tap → `POST /listings/:id/dig-deeper` → render `unknownsToAskGiver` as copyable questions / drafted giver message. **SHIPPED in mobile** (`DigDeeperCard` in `listing-detail-screen.tsx`) — badge + tap-to-dig + copyable questions; falls back to deriving `function_unstated` from `functionalStatus`/`mechanicalOrPowered` for rows whose attrs predate the projection. |
| Functional status chip | `fulfillment.functionalStatus` + `mechanicalOrPowered` | "Works (seller states)" / "Not working" / "Partially working" / — for `not_specified` + powered — "Function unstated ⚠ powered item". The powered+unstated combo is the highest-value warning the battery produces. |
| Undersold-wear flag | `evidence.wearUndisclosed` | "Photos show more wear than the ad admits" — a free honesty signal on every listing. |
| Image/text conflict | `imageTextMismatch` note / `infoGaps` | "Photos may show a different item than described" — caution banner. |
| Cosmetic vs functional effort | `frictionSignals.cosmeticEffort` / `renovationEffort` | Two-line read: "Looks rough — needs reupholstery" vs "Needs repair to work". The G1 split makes this honest; before it was one mushy number. |
| Cleanability | `frictionSignals.cleanability` | "Machine washable" / "wipe down" — matters most for baby/kid items. |
| Lot badge | `infoGaps:lot_contents_unstated` / `quantityShape:"lot"` | Pile listings get a gallery-first card + "mixed lot — see photos" instead of a fake single-item framing. |
| Photo trust | `evidence.photoQuality` | `poor` → "low-quality photos, judge carefully" or a request-more-photos prompt. |
| Retail photo marker | `evidence.photoRetailCapture` / `attrs.qualityFlags:stock_photo_only` | "Photo from retail listing — actual item unverified" — honest picker-facing reason when the giver never photographed the item (common for new-in-box). Soft marker, not a reject. |
| Outdoors exposure | `fulfillment.itemOutdoors` | "On the curb now" — time-sensitive pickup urgency. |
| Secondary kinds | `evidence.secondaryKinds` | "Also tagged: appliance" — cross-browse links, and corrects taxonomy-boundary items (rower, airsoft) the argmax misfiles. |

## 2. Handoff & logistics chips

| feature | signal | use |
|---|---|---|
| Handoff setting | `fulfillment.handoffSetting` | "Curb — first come first served" (urgency + race dynamics), "porch pickup", "indoor entry — coordinate with giver", "public meetup". Drives the claim CTA copy. |
| Environment | `fulfillment.environmentExposure` | "Pet-free stated", "smoke-free stated", "stored outdoors/damp" — allergy/hygiene-relevant badges. |
| Carry/transport | `sizeClass` + `carryCrew` + `weightClass` | "Fits in a car" / "needs truck" / "two-person carry" — the single most common failure mode of free-stuff pickups. |
| Setup cost | `tasteSpine.setup_hidden_cost`, `disassembles`, `fragility` | "Plug and play" vs "needs assembly" vs "part missing stated". Fragile → pickup-prep hint (bring blankets). |

## 3. Feed, browse & filtering

| feature | signal | use |
|---|---|---|
| "Ready to use" vs "Project" lens | `functionalStatus`, `renovationEffort` | One-tap lens toggle: ready-to-use excludes `not_working`/`functional_repair`; project surfaces them. |
| Function filter | `functionalStatus` | "Works stated only" / "include unstated" — powered items are where this bites. |
| Effort range filter | `renovationEffort` / `cosmeticEffort` | "How much work are you willing to do" slider — 0 light → heavy restoration. |
| Handoff filter | `handoffSetting` | "Curb alerts near me" — the urgency lens; `curb_fcfs` listings sort by freshness. |
| Household filters | `environmentExposure`, `audience` | "pet-free", "smoke-free", "kid items" (`audience_infantChild`), "collector" (`audience_collector`). |
| Fits-my-car filter | `sizeClass`/`carryCrew` | Exists partially — now honest via derived carryCrew. |
| Thin-evidence damping | `infoGaps:evidence_thin`, `evidenceSufficient` | Deprioritize listings the judge couldn't extract from — they're disproportionately junk. |
| Gift pitch | `presentation.giftPitched` | Seasonal badge / "good gift candidate" surfacing. |
| "Why worth your time" line | composed signals | One-line per card synthesized from the strongest signals ("works stated · fits in car · porch pickup") — the receipt compressed into the feed. |

## 4. Giver-side (first-party) uses

| feature | signal | use |
|---|---|---|
| Function self-declare | `functionalStatus` enum | The give-form asks "does it work?" — a giver declaration beats any inferred signal and fills `function_unstated` at the source. |
| Proactive gap prompt | `infoGaps` | Before publishing: "recipients will ask whether it works — add a line?" Turns the gap vocabulary into a writing aid. |
| Draft prefill | existing snap-to-give battery | Already fills condition/category; `cosmeticEffort`/`functionalStatus` now also draftable for confirmation. |
| Photo-quality feedback | `photoQuality` | At upload: "photos are too dark/blurry — retake?" directly lifts extraction quality. |

## 5. Match & scout surface

| feature | signal | use |
|---|---|---|
| Match explanations | `infoGaps`, `functionalStatus` | "Worth a look — but the ad doesn't say if it works" — honest caveats attached to alerts. |
| Project exclusions | `renovationEffort`, `functionalStatus` | "No projects" / "no powered items" as match constraints. |
| Scout facet queries | all of the above | Natural-language scout intents resolve to real facets ("a working dishwasher", "something I can wipe down"). |

## 6. Trust & transparency

| feature | signal | use |
|---|---|---|
| Verified claims | Layer-B `claimsVerified` | Already partially surfaced — the claims layer is the specificity the spine can't carry (scratches vs stains vs missing parts). |
| Confidence visibility | `modelConfidence`, flagged answers | Power-user "why is this flagged" expander showing which answers wobbled. |
| Condition dual-read | `item_condition` vs `photo_item_condition` | "Seller says good / photos read fair" — transparency into both channels. |

---

## Notes for whoever builds these

- **Endpoint live**: `POST /v1/supply/listings/:id/dig-deeper` (scope `supply:read`) → `{ unknownsToAskGiver, notes, infoGaps, usage }` (~$0.01/call — keep it user-triggered).
- **The honest-absence rule**: missing fields mean "not measured/not stated" — never render defaults. `not_specified` is a fact about the listing, not a failure.
- **G6 watch**: taste-dim picks (`aesthetic_style`, `color_palette`, …) can be confidently wrong — don't surface them as hard labels until Test D resolves; prefer them as match inputs, not badges.
- Signal precedence for badges: `function_unstated` > `image_text_conflict` > `condition_undersold` > `lot_contents_unstated` > `evidence_thin` — show at most one or two, the rest fold into the detail view.
