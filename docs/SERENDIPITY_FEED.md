# SERENDIPITY_FEED — The Finds Homepage: Mission, Algorithm & Direction

**Status:** canonical narrative for the feed workstream · 2026-12-10 · consolidates and supersedes three working documents now in `docs/archive/` (see §10). Decisions below mirror `DECISIONS.md` — that file remains the append-only record; this document is the living map.

Companion docs:

- [`TASTE_MATCH_ENGINE.md`](./TASTE_MATCH_ENGINE.md) — personal bend-over utility, taste ledger, six-engine system map
- [`NOTIFICATION_ENGINE.md`](./NOTIFICATION_ENGINE.md) — the independent interruption engine (feed never carries urgency)
- [`SLIDER_FILTER.md`](./SLIDER_FILTER.md) — the strictness dial, the only user-facing "show me less" control
- [`archive/SERENDIPITY_DESIRE_PIPELINE_PLAN_V2.md`](./archive/SERENDIPITY_DESIRE_PIPELINE_PLAN_V2.md) — the landed Tier-1.5 desire-metadata substrate this feed consumes

---

## 1. Mission

> **"94 scanned · 3 worth your time."**

The product promise is not "here are today's listings." It is a picky human picker who already sifted the pile and knows what you like, what you can carry, what you already own, what you've passed on, and how far you'll travel.

**Scale reality (dev-verified):** ~30–60 active keepers per metro per day. A user can scroll the entire daily pile in ~90 seconds. The problem is therefore **not volume filtering** — it is trust, taste-making, and the *feeling* of a picky picker at work. Every design call below is judged against that fact.

**Objective function:** time-to-treasure, not dwell. This is the opposite of engagement feeds (X/TikTok): success is the user leaving the feed *faster* with a claim, not staying longer. Any mechanic that rewards endless browsing is a bug in this product.

**The feed can end — and ending is the product.** At ~40 keepers/day the pile is clearable: "you're caught up" is a reachable, designed state, not an accident. The model is closer to an inbox you *can* zero than a timeline you can't — but clearing is permitted, never demanded: scroll-past is free, `seen` obliges nothing, and the strip fades on its own. Triage is available; adjudication is never assigned.

**The framing is "teach your Hoardr."** The user-facing story is not "rate items" or "filter the feed" — it's that the personal agent is a pet you're training: 💎 teaches taste, the toss teaches rejection, the reason chips teach *why*, `lacks`/`owns` teach facts about your life, 🦝 marks its own curiosity (wildcards). The framing is honest — taps literally write to the taste ledger — and it obligates visibility: lessons must show their receipt (`appliedFolds`, rendered as the server phrases them) and their effect (explainer strings on re-rank), or the promise is theater.

---

## 2. The system at a glance

```
sources (Craigslist, Freecycle, first-party later)
  → normalize into listings + photos            (domains/supply)
  → Judge battery: real? admissible?            (domains/judge — admission only)
  → Taste Curator: desire facets                (dealShock, scrollStopper, craftTier…)
  → listings.attrs  — the ONLY thing the feed sees

browse request
  → candidates: active, in-metro, not gone, not vetoed
  → universal base score  (freshness + dealShock + scrollStopper − quality flags)
  → five per-user estimates  (open / save / claim / pass / regret)
  → weighted combine → ~1-in-10 wildcard slots → category-diversity decay
  → ordered cards with "why" reasons

interactions (opens, saves, passes, claims)
  → fold into taste_profiles (the taste ledger) + user_listing_state
  → tomorrow's five estimates are different because of today

notification engine — INDEPENDENT (reads same substrate, owns all interruption)
```

**Boundaries that are not negotiable:**

- The feed never re-judges legitimacy — the Judge owns admission upstream.
- The feed never carries an alert-urgency score — interruption is the notification engine's own question (`NOTIFICATION_ENGINE.md`).
- The feed never sees a source — only normalized `attrs`. New sources integrate upstream, never in ranking.
- Monetization is a blending layer downstream of organic ranking, never a ranking input.

---

## 3. The shared vocabulary — the Law of the Taste Ledger

The whole personalization loop is one shared enumerable vocabulary:

```
Judge + Curator                    user interactions
      │                                  │
      ▼                                  ▼
listings.attrs: enumerable tags    tagWeightsJson: counters on the
material:solid_wood                SAME keys
aestheticStyles:[mid_century]      material:solid_wood  +8
cleanability:wipe_or_dishwasher    style:antique_ornate −5
      │                                  │
      └──────────┬───────────────────────┘
                 ▼
       countableTags(item) → look each tag up in the
       user's ledger → sum pos − neg (+ sat suppression)
                 │
          the "open / pass" estimates
```

**Law:** you can only count what's countable. The closed-spine enums exist precisely so a tap, a pass, and a listing description land on the *same key*. A tap credits every facet of the item (+1 each; gem +2); a single tap can't say *which* facet mattered — repetition disentangles. Keep tapping mid-century in any material and `style:mid_century` outruns `material:solid_wood`.

**Fold rules (live in `taste-ledger.ts`):**

| Signal | Effect |
|---|---|
| tap / gem | +1 / +2 on every countable tag — positive-only; a skip is never penalized (weak evidence) |
| claim | +6 — effort is the strongest proof of sincerity |
| pass `not_my_style` / `other` | −3 / −1 on style-dimension tags only |
| pass `too_far_or_heavy` | `logisticsBias` +0.05 (max 0.5) — physics, not taste |
| pass `bad_condition` | `conditionBias` +0.05 |
| pass `already_have` | `sat` counter on category — suppression without taste penalty |
| want declared | +2 on `canonical_category` |
| agent/Hoardr edit | writes `physicsJson` / `constitutionJson` with an auditable signal |

Feed-browse additions (Slice 2, pending):

| Signal | Effect |
|---|---|
| `eye` (more like this) | +1, pile-tap class |
| card tap-open | +2 — dwell intent, strongest browse positive below claim |
| `eye.slash` silent pass | weak or no fold — "not this one" ≠ "less like this"; **never touches style tags** |
| pass `lacks_context` | `physicsJson.lacks` fact — third bucket: style → tags, physics → biases, context → `lacks` |
| `💩` pass reason | `bad_condition` + **weak** judge-calibration signal only (loose vocabulary — "junk" can mean ugly/gross/scammy/not-for-me) |
| claim on `dependencyClass ≠ standalone` | inferred `owns` **probabilistically** — `{tag: strength}`; consumable claims strongest, `lacks` always overrides |

**Assumptions baked into this model (know them before trusting it):**

1. A tap credits every facet — patterns are truth, single acts are ambiguous.
2. Tags are independent — "mid-century *in walnut*" combinations are invisible to per-tag counters (Hoardr/constitution covers this).
3. Skips mean nothing — the profile is positive-biased; reasoned passes are the strongest signal.
4. Pass reasons are honest — misrouted reasons poison the wrong bucket.
5. The model's vocabulary ≈ the user's — bad Curator tagging corrupts the shared key.
6. Saturation persists — "already have one" holds until contradicted.
7. **The ledger never forgets (yet)** — `lastSeenAt` exists but no decay is built; first thing to revisit once profiles have months of history.

---

## 4. The ranking algorithm (decided)

```
display_score = universal_base           (freshness + dealShock + scrollStopper − quality flags)
              + w1·open    (tag affinity sum)
              + w2·save    (want/project overlap)
              + w3·claim   (distance + size + work vs learned tolerance)
              − w4·pass    (neg tags + saturation)
              − w5·regret  (infoGaps, functionalStatus, hidden cost, infestation risk…)
              then: ~1-in-10 wildcard hijack + category-diversity decay
```

Key properties:

- **Read-time scoring (P1).** ~40 candidates scored per request — milliseconds. No durable projections, no stored scores. Even X assembles For You per-request at planetary scale; durable = *state* (`user_listing_state`, taste ledger), never scores.
- **Separable estimates, never one scalar.** "Worth your time" differs per outcome; a regretted claim is *negative* value a single number can't express. Deterministic now, but the shape survives when a model predicts the components (P3).
- **Cold start is free:** all estimates = 0 → pure universal order. Personalization can never make a new user's feed worse than the baseline — it only nudges.
- **Demote, never hide.** `passed`/`suppressed` sinks below the fold but stays — inventory is too scarce to shrink, and passes re-climb on context change (new deadline, new project, bigger vehicle). Only gone-status and explicit user vetoes exit; the strictness dial stays the sole "show me less" control.
- **Wildcard slice: 1 in 10.** Slots hijacked by high-surprise items (`scrollStopper`, `dealShock`, `scarcityFeel`, niche `appealBreadth`) regardless of profile. One shot — passed wildcards demote like anything. Wildcard taps are tagged as exploration evidence, worth more than confirmations.
- **Category-diversity decay** — 8 mattresses in a 40-item feed is a bug, not data.
- **New-giver boost** — first-time givers get a visibility lift (X's new-author boost, a supply-side growth mechanic).

**Which fields feed which estimate** — the feed reads only "who is this for" fields:

- *open:* tags from `itemType`/`material`/`style`/`era`/`brand` + desire dims (`aestheticStyles`, `craftTier`, `colorMood`, `vibeTags`, `roomContext`, `audience`)
- *save:* `subcategory`/`style`/`material` vs declared wants; `idealFor`/`whoWants` soft
- *claim:* `sizeClass`, `weightClass`, `vehicleRequired`, `carryCrew`, `fitsCar`, `disassembles_stated`, `stairs`, `handoff`, `deliveryOffered`, distance
- *pass:* the user's neg'd tags + `sat` counters
- *regret:* `infoGaps`, `functionalStatus`, `setupHiddenCost`, `fragility`, `cleanBeforeUse`, `carriesMajor*Risk`, `renovationEffort` vs tolerance
- *universal base:* `dealShock`, `scrollStopper`, `scarcityFeel`, `materialsJoy`, `brandHeat`, `fixPayoff`, `conditionDip`, freshness
- **Never in ranking:** integrity plumbing (`verdictConfidence`, `evidenceFlags`, scam signals — upstream gates), ops fields (`quantity`, `blockedSignals`), copy fields (`pickerHook`, `oneLineHook`, `heroPhotoIndex` — card rendering, not scoring).

---

## 5. What the feed learns — and what it can't yet

**Live today:** `applyPileSignal` (pile taps), `applyMatchOutcome` (reason-routed passes, want-matches only), `applyAgentEdit` (Hoardr/human corrections), `taste_profiles` storage, PostGIS distance, 4 desire lenses — **plus the feed sensor (landed 2026-12-15):** `user_listing_state` milestones + serving context, `/v1/feed/commands/{seen,interact,undo}`, wired reaction buttons with deferred silent pass + reason chips + claim fold, the real `for_you` ranker (`for_you-2026-12-15.v1`), desire dims in `countableTags` (craftTier/aestheticStyles/vibeTags), verified `requires`/`requiresContext` with `lacks`/`owns` physics folds, and the 5-shelf browse layout live on hosted dev.

**Known gaps (implementation, not decisions):**

1. ~~The feed generates zero learning signal~~ — **landed:** `user_listing_state` + `/v1/feed` interaction writes.
2. ~~`countableTags()` doesn't read desire dims~~ — **landed:** Tier-1.5 desire mirror in `taste-tags.ts`.
3. ~~Claims never set `sat`~~ — **landed:** `feedFoldSpec` claim → `sat` on sat-eligible categories.
4. ~~`for_you` lens is a placebo~~ — **landed:** real ranker over `user_listing_state`.
5. No tag decay (`lastSeenAt` recorded, unused). **Still open.**
6. ~~No browse-side pass-with-reason UI~~ — **landed:** reason chips in `FeedCardReactions`.
7. The ownership graph is partially built — `dependency` gate + `requiresContext` emission + per-tag verification + `lacks`/`owns` folds landed; `attrs.requires` on existing inventory still backfills (predates the pipeline — new ingests populate it).

**And how it forgets — the unlearning ladder.** Teaching implies unteaching; four depths, each a different cost:

| Depth | Mechanism | Surface |
|---|---|---|
| wrong tap | `undo` in the strip | seconds, free |
| wrong fact | remove a `lacks`/`owns`/`sat` chip | profile ledger surface |
| wrong vibe | unlearn a learned tag | same surface |
| wrong everything | factory reset — ledger wiped, `for_you` degrades to `fresh` | settings, confirm sheet |

A reset erases what the hoardr *learned*, never what the user *declared* or *did* — wants, projects, and claims survive (`claimed` rows are real-world facts; `passed`/`suppressed`/`seen` rows clear so the pile resurrects with fresh eyes). **Decay is the default forgetting** — but class-governed (audit §4.1): declared facts (`lacks`, explicit vetoes, wants) *never* decay — forgetting "you have no fireplace" is betrayal; learned taste fades slowly; inferred facts (`owns`) fade fastest or demand re-confirmation. Decay is **read-time over retained evidence**, never a destructive weight-rewriting job — the ledger keeps raw history, effective weights are computed derivatives, rate changes never rewrite the past (audit §4.2). The hard reset is the voluntary prestige moment (the Rust-wipe analogue: the early game is the fun part), never a scheduled one — a utility that auto-forgets its users is just broken — and it ships **reversible**: "new chapter" archives the old hoardr for a grace period, so a mistaken tap doesn't erase months of training (audit §4.3). The natural offer point is a completed hunt: project filled, gem claimed — "chapter closed — fresh start?"

---

## 6. Where the code lives

New domain: **`packages/core/src/domains/feed/`** — pure, deterministic, transport-free.

```
domains/feed/
  candidates.ts   — eligibility: active, in-metro, not gone, not vetoed
  universal.ts    — the everyone-order
  estimates.ts    — open/save/claim/pass/regret, one function each, one signature
  rank.ts         — combine + wildcards + diversity → ordered rows
  explain.ts      — "why this card" reason strings
```

Rules that keep it evolvable:

- **`attrs` is the stability contract.** JEV battery growth → one `scalar()` line in `countableTags` (the vocabulary adapter, stays in `taste-ledger.ts`) + whichever estimator cares. New scrape sources and first-party listings integrate at ingestion/projection (`domains/supply`, `catalog-projection`) — **the feed must never branch on `listing.source`.**
- **Estimators are independent functions** behind `(listing, profile, state, context) → Estimate` — a future model scorer replaces `estimateOpen` alone, leaving the other four deterministic (the P3 path).
- **`rankFeed` returns rows + per-item estimate breakdowns + `rankerVersion`.** Without that, a behavior change can never be attributed to an algorithm change — this is the instrumentation that makes the "deterministic plateau" question answerable.
- Coverage test: golden fixture asserting every enumerable `attrs` key has a documented count-or-don't-count decision — vocabulary drift fails CI instead of silently losing signal.

---

## 7. Decisions ledger

| Date | Decision | One-line rationale |
|---|---|---|
| 2026-12-10 | **Feed ≠ interruption — two engines** | feed ranking is measurable; push-worthiness isn't — don't let the unmeasurable distort the measurable |
| 2026-12-10 | **Separable outcome estimates, never one scalar** | open/save/claim/pass/regret genuinely diverge; regret is negative value; same shape as X's per-action model |
| 2026-12-10 | **Demote, never hide** | inventory too scarce — passed items sink but stay, re-climb on context change; exceptions: gone, explicit vetoes |
| 2026-12-10 | **Wildcard slice = 1 in 10** | pure exploitation kills serendipity; wildcard taps are the highest-value exploration signal |
| 2026-12-10 | **Recipient physics: lazy/inferred only** | users self-select away from what they can't carry; help offers later, no quiz |
| 2026-12-10 | **P1 read-time scoring; P2/P3 deferred** | durable = state not scores; projection/model scoring earn their machinery only when deterministic plateaus |
| 2026-12-10 | **"Teach your Hoardr" framing + `appliedFolds` receipts** | taps literally write the ledger — the learned-copy renders the server's fold record (server-owned phrasing), or the framing is theater |
| 2026-12-10 | **`eye`/`eye.slash` steering pair, never thumbs** | thumbs judge the item (quality is the judge's job); the pair steers the stream — glyph says what the gesture does |
| 2026-12-10 | **Decay is default forgetting; wipe is voluntary prestige** | Rust analogue: base decay erodes stale taste continuously; a hard reset is a user-chosen new chapter, never scheduled |
| 2026-12-10 | **Companion-object gate shipped as raw nouls** | `dependency` namespace persists probabilities; the 0.7/0.3 veto band is consumer-side policy, not a write-time threshold |
| 2026-12-10 | **Algorithm audit adopted (12/14)** | `archive/SERENDIPITY_FEED_ALGORITHM_AUDIT.md` reviewed and folded in: milestone state > enum, exposure denominators vs self-fulfilling taps, memory-class decay (declared never decays, read-time compute), silent pass ≠ taste signal, probabilistic `owns` tiers, no cliff edges, control-slice wildcards, human-legible `appliedFolds` |
| 2026-12-10 | **Audit qualified (2/14)** | full conditional-chain scoring and pairwise comparative learning deferred — P(open) error propagation and co-visibility instrumentation aren't earned yet |

---

## 8. Build direction

Recorded position: **Path 3 — both, honestly sequenced** (editorial and flywheel, in dependency order). Every step is independently shippable and reversible:

1. ~~**Cards + universal order**~~ — **landed 2026-12-15:** desire layer on cards + P0 ordering.
2. ~~**State layer**~~ — **landed 2026-12-15:** `user_listing_state` milestones (see→open→save→pass→claim cumulative) + serving context (position/lens/rankerVersion = exposure denominator), pass-with-reason chips, desire-dim wiring into `countableTags`, claim→sat. The feed is now a sensor.
3. ~~**Quiet personalization**~~ — **landed 2026-12-15:** `domains/feed` + live `for_you` ranker with saturation suppression.
4. ~~**Shelves**~~ — **landed 2026-12-15:** Just dropped / Deals / Name brands / Worth fixing / Weird finds, live on hosted dev (personalization re-orders *within* shelves — never personal shelves).
5. **Metro edition** — "Today's 3" authored voice; doubles as labeled curation data. **Open — next slice.**
6. **P2 projection / P3 model scoring** — only when the data says deterministic has plateaued. The trigger defines itself now that the state layer is collecting; a shadow-eval lane can start gathering model evidence anytime.

---

## 9. Open questions

- **Homepage composition** — shelves/hero/plain-feed still unchosen; doesn't block the algorithm work above.
- **`for_you` placebo tab** — rename until real, or keep as scaffolding.
- **Tag decay policy** — direction chosen (read-time fade over retained evidence, class-governed: declared facts never decay, taste slowly, inferred facts fastest; hard wipes stay voluntary + reversible); rate/half-life still unchosen, deferred because profiles are young.
- **The "what your hoardr learned" surface** — editable ledger view (tag chips, `lacks`/`owns`/`sat` facts) that hosts the unlearning ladder + factory reset. Unowned today — settings/profile feature, not feed-slice work.
- **Wildcard adaptivity** — fixed 1-in-10 for now; loosen-when-sparse rules need live data.
- **Save** — no save interaction exists anywhere yet; needs a verb and a home.

---

## 10. Where the archaeology lives

Superseded working documents — read for reasoning, never implement against:

| Archived doc | What it still holds |
|---|---|
| [`archive/SERENDIPITY_FEED_BRAINSTORM.md`](./archive/SERENDIPITY_FEED_BRAINSTORM.md) | The 9 browsing paradigms, persona/mood vocabulary, generation-cost map — the shared UX language |
| [`archive/SERENDIPITY_HOMEPAGE_OPTIONS.md`](./archive/SERENDIPITY_HOMEPAGE_OPTIONS.md) | Options A–F × P0–P3 × S1–S3, sequencing paths, the X-algorithm appendix |
| [`archive/SERENDIPITY_PERSONAL_FEED.md`](./archive/SERENDIPITY_PERSONAL_FEED.md) | The durable-projection destination spec (deferred), lifecycle semantics, measurement plan, implementation slices |
| [`archive/SERENDIPITY_DESIRE_PIPELINE_PLAN_V2.md`](./archive/SERENDIPITY_DESIRE_PIPELINE_PLAN_V2.md) | Substrate evidence record — the 411-listing audit, desire-dim benchmarks |
| [`archive/SERENDIPITY_DESIRE_PIPELINE_PLAN.md`](./archive/SERENDIPITY_DESIRE_PIPELINE_PLAN.md) | The superseded v1 desire-pipeline draft |

**One-sentence definition:** a per-user ordering over keeper inventory where a universal smart baseline is nudged by five auditable guesses, one slot in ten is reserved for surprise, nothing learnable is ever hidden, and the only thing we store is what the user did.
