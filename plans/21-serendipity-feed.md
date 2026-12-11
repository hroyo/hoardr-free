# Plan 21 — Serendipity feed: state layer, universal ordering & personal For-you ranking

**Status:** LANDED — 2026-12-15 (Slices 1–4; Slice 5 metro edition open, P2/P3 deferred by design) · derived from `docs/SERENDIPITY_FEED.md` (canonical narrative + all founder decisions) and `docs/archive/SERENDIPITY_HOMEPAGE_OPTIONS.md` (Path-3 sequencing, adopted).
**Single source of truth:** `docs/SERENDIPITY_FEED.md` (mission, algorithm, decisions ledger, code architecture) · `docs/TASTE_MATCH_ENGINE.md` (six-engine map, Law of the Taste Ledger) · `docs/NOTIFICATION_ENGINE.md` (interruption boundary — out of scope here) · `DECISIONS.md` 2026-12-10 entries (engine split, separable estimates, demote-not-hide, 1-in-10 wildcards, lazy physics). Where silent: `ARCHITECTURE.md`, `BUILD_PLAN.md`.
**Ownership:** `packages/core/src/domains/feed/**` (new), `packages/core/src/domains/demand/taste-ledger.ts` (additive dims only), `packages/db/src/schema/**` (new `user_listing_state` table via normal schema PR), `apps/api/src/routes/finds.ts` + feed-interaction routes, `apps/mobile/src/components/pages/finds/**` + `apps/mobile/src/lib/feed-*`, `packages/evals/src/feed-*`.
**Coordination:** `packages/core/src/read-models/match-search.ts` (`browseLocalInventory` stays the candidate fetcher — feed domain consumes its rows); `domains/supply`, `domains/judge`, `domains/demand/service.ts` are read-only here; the notification engine owns all interruption.

---

## 1. Thesis

At ~30–60 keepers/metro/day the pile is scrollable in ~90 seconds — the problem is not volume filtering, it is the *feeling of a picky picker*. This plan turns the feed from a display into a sensor, then from a sensor into a picker, in dependency order (Path 3): every slice is independently shippable and none invalidates the next.

**The pivotal slice is the state layer, not the ranking.** Today the feed generates zero learning signal — no `user_listing_state`, no pass/save/seen on browse cards. Instrumentation comes first because it makes every later question (personalization lift, suppression rates, the deterministic-plateau trigger for P3) measurable at all.

## 2. Audited current state

| Piece | State today | This plan |
|---|---|---|
| Feed ordering | Pure chronology; P0 unwritten | Universal base score in the read model |
| Desire metadata | Landed in `listings.attrs` + `desire` payload on browse/detail (`pickerHook`, `heroPhotoIndex`, `dealShock`, `scrollStopper`, `craftTier`, `aestheticStyles`, `vibeTags`, `whyNotable`, quality flags) | Render on cards (Slice 1); score in `domains/feed` |
| `for_you` lens | **Placebo** — identical to `fresh` | Becomes real in Slice 4; keep as scaffolding until then |
| Card interactions | Open (navigates) only — no pass/save/seen anywhere | Slice 2 builds the interaction vocabulary |
| `user_listing_state` | Does not exist | Slice 2 — the only new durable table |
| Taste ledger | `applyPileSignal`, `applyMatchOutcome` (want-matches only), `applyAgentEdit` live; `countableTags` reads spine + fulfillment dims | Wire desire dims; add browse-interaction folds; claim→`sat` |
| Saturation | `sat` counter exists; only set via manual `already_have` pass | Claims now set `sat` on `canonical_category` + `subcategory` |
| Strictness dial | Chill/Picky/Full-Raccoon filters `fresh` browse | Sole user-facing "show me less" control; personalization never removes |
| Ownership dependency | `dependency` namespace **landed in the Jev battery** — `utilityDependent`/`consumableFor` nouls + `dependencyClass` (standalone/accessory_of/consumable_for) persist in the verdict per listing | Slice 2 adds the naming + folds (item 6); the gate data accumulates from now on |
| Notification engine | Separate doc/engine (decision: interruption never enters feed score) | Reads same `user_listing_state` later; zero feed-side work here |

## 3. Schema — `user_listing_state` (the only durable artifact)

Durable = **state, not scores** (X-validated: even their For You persists engagement state, never feed rows).

```text
user_listing_state
  user_id          fk users.id
  listing_id       fk listings.id
  pk (user_id, listing_id)

  -- milestone columns, not one enum (audit §3.1): interactions are a
  -- cumulative sequence (see→open→save→pass→undo→claim), a single state
  -- overwrites earlier milestones and loses the order that explains them
  first_seen_at    timestamptz
  last_seen_at     timestamptz
  seen_count       int
  seen_ms          int          — cumulative viewport dwell, exposure quality
  opened_at        timestamptz
  saved_at         timestamptz
  unsaved_at       timestamptz
  passed_at        timestamptz
  pass_reason      not_my_style | too_far_or_heavy | bad_condition | already_have | lacks_context | other | null
  claimed_at       timestamptz
  suppressed_at    timestamptz  — system overlay (saturation, learned aversion)
  suppressed_reason text

  -- serving context (audit §3.1): every lesson needs "what, from where" —
  -- the exposure/opportunity denominator that keeps selection bias honest
  last_served_at       timestamptz
  last_served_position int
  last_served_lens     text     — fresh | for_you
  last_served_ranker   text     — rankerVersion at serve time
  wildcard_impressions int
  wildcard_taps        int
```

Notes:
- `suppressed` = system overlay, distinct in kind from user milestones — it gets its own columns, never a shared enum slot.
- A derived `state` may exist for convenience; it is never the source of truth.
- No score columns, ever. Scores are read-time derivatives; `rankerVersion` travels in responses and `last_served_ranker` on the row, not as a verdict.
- Exposure counting is the anti-self-fulfilling loop (audit §3.3): tap-rate needs opportunities-shown, or "show more X → more taps on X" manufactures taste.
- Wildcard impressions AND taps both record — a wildcard tap is exploration evidence, a wildcard impression-then-skip is not a dislike.

## 4. `packages/core/src/domains/feed/` — the algorithm module

Pure functions, no DB handles, no HTTP. Signature contract:

```ts
type FeedContext = { userId: string; areaCenter: Point; now: Date; strictnessTier: Tier };
type Estimate    = { score: number; reasons: string[] };   // per-outcome, explainable
// independent estimators — a future model scorer replaces ONE, not the ranker
estimateOpen / estimateSave / estimateClaim / estimatePass / estimateRegret
rankFeed(candidates, profile, states, ctx) →
  { rankerVersion, rows: { listingId, order, score, components, wildcard, reasons }[] }
```

```
display_score = universal_base                     (freshness + dealShock + scrollStopper − qualityFlags)
              + w1·open  + w2·save  + w3·claim
              − w4·pass  − w5·regret
              → × availability risk     (freshness is a proxy for "still there" — audit §3.10)
              → × feasibility scaler    (ownership/physics gates scale desire, not just subtract — audit §5)
              → wildcard slots every ~10th position (surprise-ranked: scrollStopper/dealShock/scarcityFeel/niche appealBreadth)
                · ~5% of wildcard slots = genuine random — the control group that makes
                  personalization lift measurable (audit §3.11)
              → similarity diversity decay (tags+size+style+category, not canonical_category alone — audit §3.12)
              → passed/suppressed rows sink to tail — never removed
```

Semantics the estimators keep (audit §3.2): the five outcomes are a funnel — open → save → claim → regret — not parallel votes. v1 keeps the weighted sum (a literal conditional chain propagates P(open) error into everything), but estimate names/units preserve the conditional structure (`save` reads "likely to save *given* open") so the chain can replace the sum when the data earns it. All confidence-derived effects interpolate smoothly — **no cliff edges**: the 0.7/0.3 band defines zones for policy/explainability, the demote *factor* is a continuous function of probability, never a step (audit §3.7).

## 5. Slices

### Slice 0 — P0 universal ordering *(hours, one read-model change)*
`browseLocalInventory` ORDER BY becomes `dealShock`/`scrollStopper`-weighted freshness with quality-flag demotion instead of pure chronology. The baseline every later step must beat; also makes `fresh` meaningfully better today. **Landed (2026-12-15):** `match-search.ts` ORDER BY now mirrors `universalBase()` in `domains/feed` (6·exp(−age/72h) + 1.5·dealShock + scrollStopper − 1.5·qualityFlags, `created_at` tiebreak) — `fresh` is by construction the cold-start `for_you` order.

### Slice 1 — Desire rendering on cards *(Option A, client-only)*
Cards render `pickerHook` (or `oneLineHook`) instead of raw title, `heroPhotoIndex` cover, brand/craft chips, quality-flag treatment. 1–2 days; every later slice reuses these components. `for_you` tab stays placebo (decision: keep as scaffolding). **Landed (2026-12-15, progressive enhancement):** `desire` typed on `ListingWithPhotos`; card renders `pickerHook` headline (raw title fallback), `whyNotable` body (raw description fallback), `heroPhotoIndex` cover (bounds-checked, photo[0] fallback), brand + craftTier in the meta line (absent/`not_applicable` → omitted). Unscored listings render raw — the `desire` payload is optional by contract. Quality-flag *visual* treatment (dimming/badge) still open — flags already demote in ranking.

### Slice 2 — State layer *(the pivotal build)*
1. `user_listing_state` table (§3) via schema PR.
2. Interaction endpoints: `seen` batch (viewability-driven), `open`, `save`, `pass` with reason chips (reuses `demand.ts` pass-match reason vocabulary — same enum, new browse path), plus `undo` — a real call applying the inverse fold server-side, never a client-side illusion. **Responses carry `appliedFolds`** — the exact ledger deltas the write produced (`{tag|fact, delta}[]`), so the client renders the receipt verbatim and the "learned" UI can't drift from what actually folded (honest-by-construction; the no-op/cap case renders what applied, not what was asked). The server owns **human phrasing** too — `appliedFolds` ships a canonical readable string per fold (`"fewer chrome pieces"`, never `aesthetic_style:mid_century -3`); faithful ≠ raw machine keys (audit §4.6). Fold deltas: `open` → +2 (dwell intent, the strongest browse positive below claim); `eye` → +1; silent pass → **weak or no fold** (audit §4.4 — an unexplained pass is "not this one," never a style-tag penalty); reasoned pass → the specific bucket only; `save` ships endpoint-first — its card affordance lands with Slice 1 (detail page / long-press), no verb invented here.
3. Taste-ledger folds for browse interactions — extend `taste-ledger.ts`:
   - desire dims into `countableTags`: `aesthetic_styles` (array), `craft_tier`, `color_mood`, `vibe` (array), `fix_payoff`, plus `deal_shock`/`scroll_stopper` as scoreable dims
   - `claimed` outcome sets `sat` on `canonical_category` + `subcategory` (closes the "no second dining tables" gap) — **category-aware, not uniform** (audit §3.9): `supplyModality`/`quantityShape` gate it — chairs pluralize (one claim ≠ sat), consumables/`consumable_for` items *never* saturate (refills regenerate demand — the dependency ontology pays for itself here), pairs/sets expect multiples
   - wildcard-tagged folds carry exploration provenance
4. Coverage test: golden fixture asserting every enumerable `attrs` key has a documented count-or-don't-count decision — vocabulary drift fails CI.
5. Mobile — the interaction vocabulary ("teach your hoardr" framing): every card carries a quiet reaction pair — `eye` (more like this → weak positive, pile-tap-class +1 to tag weights) and `eye.slash` (fewer like this → `passed`, sinks to tail; **the silent pass folds weakly or not at all and never touches style tags** — "not this one" is not "less like this," audit §4.4). Card tap-open folds +2 (dwell intent, below claim). Tap-only, never swipe — infinite feed. **The throw:** `eye.slash` flings the card off-screen (transform/opacity-only, ~250ms, reduced-motion → instant collapse); a thin reason strip slides into the same slot — `[not my style] [too far] [rough shape] [have one] [💩] · undo`, with the item-named `lacks` chip first when `requires` fires (`no fireplace`, pictogram emoji where legible: 🔥🐕🛻). No modal, no scroll jump, MVCP-compatible; ignored = silent pass, undo restores. **Glyph semantics:** `eye`/`eye.slash` steer the stream (more/less like this) — deliberately *not* thumbs (judges the item = quality-verdict misread). `💎` marks "keeper for me" positives; `💩` is a *reason* ("it's junk" → `bad_condition` + judge-calibration signal), never the pass button; `🦝` marks wildcard slots ("your hoardr slipped this in"). 👍 on dependent items never infers `owns` — only claims do. **Learned receipts (appliedFolds):** the strip's terminal state is a mono log line rendering the server-owned canonical phrasing — `hoardr −3 mid_century · −1 chrome`, `hoardr learned: no fireplace`, `hoardr knows: you have a dining table` (facts get "learned/knows", weights get ±N — never mixed; raw tag namespaces never surface, audit §4.6). Fatigue rule: narrate novel lessons (first-seen tags, `lacks`/`owns`/`sat` facts), compress repeats (`learned 4 things`), silence on no-ops. Undo reverses the write. `seen` batches via `onViewableItemsChanged`; not-tapped is never a pass.
6. **Context-aware pass — `requires` × `lacks`/`owns` ownership matching:** the battery gate **already landed** — `utility_dependent` + `consumable_supply` nouls emit `dependency.{utilityDependent,consumableFor,dependencyClass}` (standalone/accessory_of/consumable_for) per verdict. Scope is **companion objects only** — prerequisites an owner must possess (fireplace, kiln, piano). Effort/logistics prerequisites are already owned by `setupHiddenCost` (`needs_part_or_consumable` = the missing-slats case), `renovationEffort`, `disassemblesStated`, and the logistics attrs — never routed through `requires`. **Naming = emission + Jev verification:** Curator emits `requiresContext: string[]` — **open snake_case, `vibeTags`-style** (unbounded; prompt anchors the common prerequisites — fireplace, kiln, boat_dock… — as a prior, off-list invention allowed for the long tail). Speculative fan-out then verifies each emitted string with a per-tag Noul in the *same* request ("does this item require `tag`?") → `requires` persists `{tag: probability}` — **unverified strings never reach matching**. **User side is bidirectional:** tap = declared `physicsJson.lacks` (open strings, same section as vehicle — **not** tag weights); claims on `dependencyClass ≠ standalone` items write inferred `physicsJson.owns` — **as probabilistic evidence, never fact** (audit §3.8: users declare facts; the system only suspects). `owns` stores `{tag: strength}` with evidence tiers — `consumable_for` claims are the strongest inferrable owns signal (a refill is useless without the parent), `accessory_of` weaker, single claims weakest; `lacks` always overrides `owns` when both name the same tag. `domains/feed` matching is a continuous demote factor over `requires[tag]` — the 0.7/0.3 bands mark policy/explainability zones only, no cliff (audit §3.7); `owns` intersection boosts scaled by strength. Declared facts may hide; inferred signals only demote/boost proportionally. Per-card chip mirrors the requirement name ("No fireplace"); long-tail strings get a generic "I don't have this" surface. `lacks_context` pass_reason folds to `lacks`, never style tags — third bucket: style → tag weights, physics → biases, context → `lacks`. Countable as `requires:*`. Known gap: synonym drift (`hearth` vs `fireplace`) — prompt anchoring covers the mass, small alias map only if drift proves real, semantic equivalence is P3-scorer territory. Contract change: `requiresContext` joins the desire schema — coordinate via contracts PR. **Landed (2026-12-15):** Curator emits `requiresContext` (open snake_case, companion-objects-only prompt rule, max 3); `JevJudgeModelPort.verifyRequirementTags` runs the per-tag noul pass (refusals dropped, `{tag: probability}` returned); the sweep route writes verified tags to `attrs.requires` (unverified names never persist); `countableTags` counts `requires:*` ≥0.5; claim folds infer `owns` from `attrs.requires` keys ≥0.5. **Deferred to the contracts PR:** `requiresContext`/`requires` on `SupplyDesireProfile` + `DESIRE_MIRROR_ATTR_KEYS` — until then drafts are stripped in `assembleDesireProfile` and the verified map lives on `attrs` only. Still open: `domains/feed` continuous demote/boost (Slice 3), mobile `lacks` chips (item 5).

### Slice 3 — `domains/feed` + live `for_you` *(P1)*
- `candidates.ts` eligibility, `universal.ts` base, `estimates.ts` five estimators, `rank.ts` (wildcards + diversity + tail demotion), `explain.ts` reason strings.
- `/v1/supply/listings?lens=for_you` routes through `rankFeed` with profile + state hydration; response carries `rankerVersion` + per-item reasons.
- Cold-start property verified in tests: empty profile ⇒ pure universal order, never worse.
- **Landed (2026-12-15):** `domains/feed` ships as `types.ts` + `universal.ts` (base + availability-risk + feasibility scaler) + `estimates.ts` (five conditional-named estimators; `sat` feeds `estimatePass`) + `rank.ts` (weighted sum → ×availability ×feasibility → wildcard slots every ~10th, ~5% seeded-random control → similarity diversity decay on tags+size+style+category → tail-sink). `explain.ts` folded into rank/estimates — reasons compose where they originate. `countableTags` moved to `read-models/taste-tags.ts` (re-exported from taste-ledger) so feed consumes it without a cross-domain import. Route: `lens=for_you` requires identity (human or delegated), hydrates attrs/profile/states, orders rows, emits `rankerVersion` + per-row `feedRank{score,reasons,wildcard,wildcardControl}`; `requires` merged on both browse paths. Mobile: `seen` events carry `servedPosition/lens/ranker/wildcard` (→ `last_served_*` + `wildcard_impressions`), `open` carries wildcard provenance (→ `wildcard_taps`), 🦝 marks wildcard cards. Still open: eligibility/`candidates.ts` hardening is implicit in `browseLocalInventory` today (keeper-verdict pool) — revisit when for_you adds its own filter stages.
- Learned physics enters via `logisticsBias`/`conditionBias` only (decision: no recipient-physics quiz; help offers are the fulfillment engine's later surface).

**Client apply semantics (staged re-rank, X-style):** the server re-scores on every request, but the displayed order never re-sorts mid-scroll — re-ranks stage behind the existing "N keepers" pill and apply only on tap/pull-to-refresh, with `maintainVisibleContentPosition` re-enabled so the viewport anchors to the card under the thumb. The pill counts *genuinely new arrivals*; algorithmic promotions (already-ingested items that climbed on re-rank) apply silently with the same tap — the count stays honest ("new" means new) while the reorder still lands. Copy distinguishes the two: arrivals get the number; the re-rank is felt, not quantified.

### Slice 4 — Shelves *(Option B)*
Sectioned front page on top of Slice 1 cards: Deals / Name brands / Worth fixing / Weird / Just dropped, hide-when-empty (<3), dedup vs chronicle. Personalization later re-orders *within* shelves — never personal shelves. **Landed (2026-12-15):** `composeShelves` in `domains/feed/shelves.ts` — display order = claim priority (just_dropped takes the literal newest 6 first, then deals ≥2 / brands / fixers easy_high_roi+weekend_project / weird ≥2, capped at 8, hidden under 3); each listing claims at most one shelf and is removed from the chronicle. Route: `GET /listings?layout=shelves` (browse path, pool widens to ≤300) returns `{layout, shelves[{id,title,items}], listings=chronicle}` — flat clients degrade to the chronicle; combines cleanly with `lens=for_you` (rank first, compose over ranked order = personalization within shelves). Mobile: `shelves` client-side lens (default + lead tab), `shelf:<id>:<title>` header rows interleaved into the existing list, strictness dial filters inside shelves, `seen` carries lens=shelves. Thresholds mirror `desireLens` SQL (`dealShock≥2`/`scrollStopper≥2`/brand non-null/fixPayoff enum). Open: staged re-apply only covers the chronicle (`pending`); shelf shape changes swap immediately on refresh.

### Slice 5 — Metro edition *(Option C)*
"Today's 3" authored hero — one shared LLM call per metro per few hours over grounded `pickerHook`/`visualSummary` facts (~$0.04/day). New-inventory-triggered regeneration, not wall-clock. Doubles as labeled curation data.

## 6. Explicitly deferred — do not build here

- **P2 durable projection** — earns machinery only when async model scoring makes read-time scoring impractical.
- **P3 batched model match scoring** — trigger is a measurable deterministic plateau; requires Slice-2 data first. **Shadow-eval lane is the exception:** once `user_listing_state` exists, Jev-style scoring can run silently on a served-items sample (no feed effect) so the plateau question has evidence before it's reached (audit §3.6) — cheap judgement extraction, not the P3 build. **Jev answers narrow questions about the listing vs profile — it never predicts user behavior** (audit §3.5). **First home is `domains/demand`, not the feed:** Jev-style batched scoring (state = brief + compact listing cards, per-outcome Score questions, one batched request per user per refresh — validated by TypeSafe's batched Choice/Score pattern) lands as a reranker rung on want/project matching, where declared intent is unambiguous and match conversion is measurable. Feed estimators adopt the model backend only after it proves lift on declared intent — one batched call could serve the five separable estimates, but it graduates to the feed with evidence, not vibes.
- **All interruption** — push/digest/urgency/budgets belong to `NOTIFICATION_ENGINE.md`.
- **Save destinations / collections** — `saved` state exists but has no surface yet; a verb, not a feature.
- **Swipe micro-steering (S3)** — optional accelerant after S2 exists; brand-register decision pending.
- **First-party declared physics** — ingestion concern (`catalog-projection`), never feed code.
- **Pile gem (💎) +2 weighting** — the onboarding gem affordance doesn't work reliably today; `applyPileSignal`'s `gem` branch stays dormant and pile taps fold +1 uniformly. Revisit when the onboarding pile is rebuilt.
- **"What your hoardr learned" surface + factory reset** — the editable-ledger profile view that hosts the unlearning ladder (fact chips, unlearn-tag, wipe). Settings/profile feature, outside this plan's write-side ownership; tracked in `SERENDIPITY_FEED.md` §9. Two audit amendments travel with it: **reset = "new chapter" with archived grace period** (a restore path; a mistaken tap must not erase months of training, audit §4.3), and **memory classes govern decay** — declared facts (`lacks`, explicit vetoes, wants) never decay, learned taste fades slowly, inferred facts (`owns`) fade faster or demand re-confirmation (audit §4.1). Decay is **read-time over kept evidence, never a destructive weight-rewriting job** — the ledger keeps raw lesson history; effective weight is a computed derivative, so rate changes never rewrite the past and bugs can't destroy months of training (audit §4.2).
- **Comparative/pairwise choice learning** ("A beat B" vs "B is disliked," audit §3.4) — better signal theory than skip-penalties, but needs co-visibility instrumentation the v1 viewport data doesn't yet give; revisit once `seen_ms`/position data exists.

## 7. Verification

- Unit: estimators (persona fixtures — fixer/collector/minimalist diverge on the same pile), rank composition (wildcard cadence, diversity decay, tail demotion, re-climb), fold correctness (desire-dim counting, claim→sat, reason routing).
- Contract: `lens=for_you` response shape, `rankerVersion` presence, `user_listing_state` transitions.
- Eval corpus: persona-divergent feed snapshots asserting top-K composition per persona (`packages/evals/src/feed-*`).
- North-star measures (post-instrumentation, per archived PERSONAL_FEED §15): feed→open, open→save, save→claim, pass-by-reason mix, wildcard→open vs profile→open.

## 8. Merge criteria

- `pnpm check:types` + `pnpm test:unit` green incl. new feed tests
- `pnpm check:boundaries` clean (`domains/feed` imports no route/db internals; reads `read-models` rows + `demand/taste-ledger` exports only)
- Dev-lane deploy verified via immutable URL `/health` per lane rules
- `docs/SERENDIPITY_FEED.md` §5 gap table updated to reflect landed slices
