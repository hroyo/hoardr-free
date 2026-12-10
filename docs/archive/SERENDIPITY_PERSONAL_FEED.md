# SERENDIPITY_PERSONAL_FEED — Per-User “For You” Feed: State, Ordering & Suppression

> **ARCHIVED 2026-12-10 — superseded by [`docs/SERENDIPITY_FEED.md`](../SERENDIPITY_FEED.md).** Retained as the durable-projection destination spec (deferred), state lifecycle, and measurement plan. Read for archaeology, never implement against it.

**Status:** proposed feature design · 2026-12-10 · docs-tier working spec, not yet a canonical contract.

> **Sequencing revision (2026-12-10, reconciled with [`SERENDIPITY_HOMEPAGE_OPTIONS.md`](./SERENDIPITY_HOMEPAGE_OPTIONS.md) §3 + its X-algorithm appendix):**
> This document's *destination* is the durable per-user projection — but the projection is **deferred**, not the foundation. The current phase is **query-time personal scoring over `user_listing_state`** (Option-D engine P1): at ~40 eligible candidates per read, per-user scoring costs milliseconds and needs no stored feed rows. What IS durable from day one is *state, not scores* — seen/passed/saved/claimed/suppressed plus reasons (§10–§11), exactly the persistence X's production For You feed uses at far larger scale. The durable projection (§5 target architecture's projection step, §18 Slice 3) earns its machinery only when scoring becomes async/expensive (model match scoring, §7 rung 2) or when routing-time delivery decisions (push/digest, §8–§9) need precomputed rows. Read §5 as the end-state the system converges toward; read §18 Slices 1–2 as the live implementation surface.
>
> **Boundary clarification (2026-12-10, DECISIONS.md):** this document owns the *browse surface only* — state, ordering, suppression. All interruption concerns (alert urgency, attention budgets, push/digest/delivery, fatigue) belong to [`NOTIFICATION_ENGINE.md`](../NOTIFICATION_ENGINE.md) as an independent engine reading the same substrate. Feed ranking is measurable today; push-worthiness is not, and mixing an unmeasurable objective into the feed scorer would corrupt the measurable one. §8 below is now an *engine* split, §9/§14/§18-Slice-4 are retained as notification-engine rationale, and `alertUrgency`-style fields in §10 are written by that engine, not this one.

Companion docs:

- [`SERENDIPITY_HOMEPAGE_OPTIONS.md`](./SERENDIPITY_HOMEPAGE_OPTIONS.md) — the composition/engine/steering decision frame this architecture plugs into (Option D, engines P1–P2)
- [`TASTE_MATCH_ENGINE.md`](../TASTE_MATCH_ENGINE.md) — personal bend-over utility and the six-engine system map
- [`NOTIFICATION_ENGINE.md`](../NOTIFICATION_ENGINE.md) — per-user desirability and alert-delivery boundary
- [`SERENDIPITY_DESIRE_PIPELINE_PLAN_V2.md`](./SERENDIPITY_DESIRE_PIPELINE_PLAN_V2.md) — landed Tier-1.5 Object-of-Desire metadata pipeline (archived: fully consumed)
- [`SERENDIPITY_FEED_BRAINSTORM.md`](./SERENDIPITY_FEED_BRAINSTORM.md) — browsing paradigms, shelves, personas, and homepage composition

External inspiration: the `one_piece` agent-swarm “Jev feed” experiment. The useful lesson is **not** its code or exact mechanics. The useful lesson is the control loop: score a noisy shared stream asynchronously, maintain a personalized queue per recipient, keep routine updates quiet, and reserve interruption for genuinely urgent items.

---

## 1. Plain-English thesis

Hoardr should not make users sift the raw free-stuff pile.

Hoardr should behave like a picky human picker who knows:

- what you like,
- what you can carry,
- what you already own,
- what you have passed on before,
- how far you will travel,
- how much repair or uncertainty you tolerate,
- and how often you want to be interrupted.

The product promise is not “here are today’s listings.” It is:

> **“94 scanned · 3 worth your time.”**

The way to deliver that promise is to turn judged keeper inventory into a **durable per-user feed projection**. Every relevant listing is scored against a user’s life and stored with its reasons, state, and urgency. The app then reads that personal projection instead of treating “For you” as just another inventory filter.

---

## 2. Where Hoardr is today

### Already built upstream

The supply-side metadata substrate is real and landed:

1. The Judge decides whether a listing is real, safe, and admissible.
2. The Tier-1.5 Taste Curator enriches keepers with desire metadata: brand, craft tier, deal shock, fix payoff, scroll-stopping weirdness, aesthetic styles, vibe tags, visual summary, picker hook, and related fields.
3. Countable desire fields are mirrored into GIN-indexed `listings.attrs`.
4. `browseLocalInventory` can already filter those mirrored attrs into editorial shelves such as **Deals**, **Name brands**, **Fixer-uppers**, and **Weird**.
5. The mobile Finds feed already exposes those lenses as user-facing chips.

That means the upstream question — **“what is this object and why might anyone want it?”** — is increasingly answered.

### Still missing downstream

Those editorial shelves are not personalization.

They answer:

> “What kinds of generally interesting things are in the pile?”

They do not answer:

> “Which three of these are worth *your* time today?”

The current `browseLocalInventory` read model is deliberately a fresh-keeper browse query: no semantic ranking and no want context. The mobile client passes `fresh` or `for_you`, but the server does not yet use that lens to build a meaningfully different personal ranking.

The demand system already matches explicit wants and projects against active inventory, using semantic/text fit, distance, fulfillment feasibility, and taste-ledger affinity. That is valuable, but it is not the serendipity feed. It starts only when a user explicitly declares a want. The missing product is broader:

> continuously route interesting keepers into a personal queue even when the user did not know to ask for them.

---

## 3. The three different meanings of the feed

Keep these meanings separate. Mixing them creates a Frankenstein feed.

### Fresh

**“What just entered the pile?”**

Newest keeper inventory, optionally narrowed by category, distance, size, or editorial shelf. It is public, mostly deterministic, and not personal.

### Editorial shelves

**“What kind of treasure is in the pile?”**

Examples: Deals, Name brands, Fixer-uppers, Weird, Curb Radar, Zero-work gems. These are human-readable filters over shared metadata. They are useful because they make the pile legible.

They are still universal shelves, not personal judgment.

### For you

**“What did Hoardr set aside for you?”**

A per-user projection of keeper inventory, ranked by personal pull minus personal friction, with seen/passed/claimed state and explicit reasons.

This is the feature described in this document.

### Alerts

**“What is worth interrupting you for?”**

Alerts are not the same thing as feed relevance. A good item can belong in the feed without deserving a push notification.

Interruption requires both:

1. high personal utility, and
2. a reason acting now matters.

---

## 4. Core design rule

> **Score the item against the person’s life, not in a vacuum.**

A broken commercial espresso machine is treasure to one user and landfill-adjacent stress to another. A truck-required dresser may be a great object and still be a bad match for a no-car user. A second dining table may be irrelevant immediately after the user claimed one.

That is why desirability belongs downstream of the Judge. The Judge decides whether the listing is real and accurately described. The personal feed decides whether it is worth *this* user’s attention.

---

## 5. Target architecture

```text
keeper inventory event
  → candidate generation
  → per-user hard eligibility
      geo / active inventory / user blocks / basic safety visibility
  → deterministic fulfillment feasibility
      vehicle, carry crew, stairs, size, weight, distance, timing
  → cheap taste score
      countable attrs + taste ledger + explicit wants/projects + saturation
  → optional batched model match score
      borderline/high-potential items scored against the rendered user brief
  → durable per-user feed projection
      score, reasons, urgency, state, timestamps, model/rule provenance
  → feed read model
      For you list, grouped sections, explanations, freshness state
  → attention policy
      quiet feed entry / digest / push now / suppress
```

The architecture is a cascade from cheap to expensive. Most work should happen in deterministic code. Model calls refine uncertainty; they are not the foundation.

---

## 6. The user brief

The per-user scoring input is the **UserTasteDocument** plus live behavioral state. In plain English, it is the answer to:

> “What kind of picker is this person today?”

It should include:

- declared wants and active projects,
- countable taste-ledger likes and dislikes,
- prior taps, saves, claims, passes, and pass reasons,
- style/material/category affinities,
- strictness or persona mode,
- vehicle, carry crew, stairs tolerance, and cleanability tolerance,
- home/work area and maximum useful travel distance,
- pickup timing constraints,
- saturation: things the user already has or just claimed,
- attention tolerance: how often pushes actually lead to action.

The brief is not static profile trivia. It is a living operational document. It should change when the user claims a dresser, passes on bulky items, says “not my style,” or switches into Curb Runner mode on Saturday morning.

---

## 7. Scoring cascade

### Rung 0 — hard eligibility, $0

Remove what should never be considered:

- inactive or gone inventory,
- out-of-area inventory,
- user-hidden or user-passed items,
- impossible fulfillment cases,
- hard personal vetoes already expressed by the user.

### Rung 1 — deterministic personal utility, $0

*Score shape decided 2026-12-10 (DECISIONS.md): never one scalar. Each candidate carries separable outcome estimates — open / save / claim / pass / regret — combined by weighted sum only at display time, with the winning component named in the card's "why." Regret is a first-class negative outcome (a regretted claim burns real-world effort).*

Compute the outcome components from countable facts:

- category/material/style/tag affinities,
- explicit want/project overlap,
- distance and freshness,
- size/weight/carry feasibility,
- cleanability/renovation boundaries,
- dealShock, fixPayoff, brand, scrollStopper, craftTier,
- saturation penalties,
- editorial quality signals.

This rung must always work, even with no model availability.

### Rung 2 — batched Jev/model match score, cheap and bounded

For borderline or high-potential items, score listings against a rendered user brief in batches.

This is the Hoardr analogue of the `one_piece` Jev router, but the scale is much smaller. Hoardr’s own scale reality is tens of eligible new listings per metro per day, not millions. The purpose is not hyperscale retrieval; it is better attention allocation.

Model output should answer questions like:

- Is this meaningfully aligned with the user’s active taste brief?
- Is this a treasure-level exception worth relaxing normal strictness for?
- Is this a poor fit despite superficial keyword overlap?
- Is it duplicative of something the user already has or just claimed?

### Rung 3 — conversational reranking, on demand only

Scout or Ask Hoardr can reason relationally over the shortlist:

- “What pairs with my credenza?”
- “What can I grab in one Honda Fit trip?”
- “Which of these is actually worth fixing?”
- “What should I skip and why?”

This belongs in the Agent Harness, not in the always-on feed scorer.

---

## 8. Feed relevance and alert urgency are separate scores — and separate engines

*Updated 2026-12-10: the split below is now an engine boundary (DECISIONS.md). "Feed relevance" is computed by this feed's query-time scorer; "alert urgency" is computed independently by `NOTIFICATION_ENGINE.md`. This section stays as the rationale for why the two questions must never share one number.*

Do not collapse everything into one number.

### Feed relevance

Answers: **“Should this appear in this user’s For you feed?”**

Inputs include taste fit, practical feasibility, novelty, quality, and personal uncertainty tolerance.

### Alert urgency

Answers: **“Should we interrupt this user right now?”**

Urgency should require a reason acting now matters:

- very high personal fit,
- unusually strong deal shock or scarcity,
- curb/FCFS pickup,
- explicit deadline,
- close distance and easy logistics,
- high probability the item will disappear quickly,
- direct match to an active project or explicit want.

A nice lamp may be feed-worthy but not push-worthy. A perfect dresser ten minutes away with a same-day pickup window may be both.

---

## 9. Attention as a budget *(notification-engine scope — retained as rationale)*

The feed should behave like a picky picker, not a mailing list.

The system should keep a bounded attention budget per user. Exact numbers are product policy, but the principle is fixed:

- most matches enter quietly,
- fewer appear prominently in For you,
- fewer still become digest items,
- almost none become immediate pushes.

The alert budget should be measured, not vibes. If users usually act on fewer than the top three alerts, the budget tightens. If suppressed items repeatedly would have been claimed, it loosens or the scoring is wrong.

The north-star metric remains **alert → claim rate**, with secondary signals for time-to-claim, regret/abandonment, pass reasons, and suppressed-alert precision.

---

## 10. Per-user feed entry lifecycle

The personal projection should make user/listing state explicit.

Minimum conceptual states:

- `unseen` — routed but not shown yet,
- `seen` — appeared in the feed,
- `opened` — user opened details,
- `saved` — user explicitly saved or marked interest,
- `passed` — user dismissed it, ideally with a reason,
- `claimed` — user initiated or completed a claim,
- `expired` — listing went stale or became unavailable,
- `suppressed` — intentionally hidden by saturation, duplicates, or feedback.

Each entry should carry:

- user ID and listing ID,
- feed relevance score,
- alert urgency score,
- deterministic score components,
- model score/provenance when used,
- human-readable reasons,
- first routed time,
- first/last seen time,
- last meaningful listing revision considered,
- delivery decision: quiet, digest, pushed, suppressed,
- outcome state.

This is what prevents the product from repeating itself and makes the picker auditable.

---

## 11. Seen, passed, and claimed are product-critical

The system must learn from what the user has already consumed.

*Suppression policy decided 2026-12-10 (DECISIONS.md): the feed reorders, it does not remove — inventory is too scarce to hide. `passed`/`suppressed` = strong demotion below the fold, re-climbable on meaningful listing or user-context change; only explicit user vetoes and gone-status items disappear.*

Basic rules:

- Do not keep resurfacing a passed item *(re-pin near top or re-alert — demotion below the fold is allowed and expected)*.
- Do not re-alert for typo-only listing edits.
- Do silently remove gone items from routine feeds.
- Do notify when a saved or claimed item materially changes.
- Do suppress near-duplicates after a successful claim.
- Do use pass reasons to update the taste ledger.
- Do distinguish “not interested” from “logistically impossible.”

The emotional goal is that the feed feels attentive. It should remember what the user taught it without making the user manage a complicated settings page.

---

## 12. Backfill behavior

A user should not start with an empty personal feed just because inventory arrived before they did.

Backfill should happen when:

- a new user completes onboarding,
- a user creates or updates a project,
- a user declares a want,
- important physics constraints change,
- the user moves or expands their travel radius,
- the user gives strong “more like this” feedback.

Backfill scans currently active keeper inventory and writes personal feed entries. Explicit wants already have a primitive version of this behavior; the serendipity feed generalizes it beyond exact wants.

---

## 13. Adaptive strictness

Strictness should adapt to inventory volume and user behavior.

Become stricter when:

- inventory volume is high,
- the user ignores alerts,
- the user passes often,
- the user is in a high-strictness mode,
- similar items were already claimed or passed.

Become looser when:

- inventory is sparse,
- the user is new and the system lacks evidence,
- the user intentionally enters an exploratory mode,
- the item is unusual enough that rigid rules would hide treasure.

This adaptation should be explainable. The goal is not to hide inventory mechanically; it is to protect attention while preserving genuine serendipity.

*Exploration policy decided 2026-12-10 (DECISIONS.md): ~1-in-10 feed positions are reserved for wildcards — items ranked by universal surprise facets (`scrollStopper`, `dealShock`, `scarcityFeel`, niche `appealBreadth`), not personal fit. Fixed slice from day one, adaptively tunable later; passed wildcards demote like everything else.*

---

## 14. Meaningful-update routing

Listing changes should trigger re-routing only when they matter.

Meaningful examples:

- pickup deadline appears or changes,
- quantity remaining changes,
- pickup location becomes more precise,
- photos materially improve,
- condition or completeness claims change,
- handoff changes to curb/FCFS,
- item is marked gone or unavailable.

Non-meaningful examples:

- typo fixes,
- punctuation-only edits,
- no-op projection rewrites.

If an item is gone, remove it quietly for most users. Notify only users who saved it, claimed it, or were recently interrupted about it.

---

## 15. Measurement plan

Measure the routing layer as a product system, not as a model demo.

Core counters:

- keeper listings eligible for routing,
- users evaluated per batch,
- entries filtered before write,
- entries written to personal feeds,
- entries surfaced in For you,
- entries suppressed,
- pushes sent,
- digests sent,
- feed impressions,
- card opens,
- saves,
- passes by reason,
- claims,
- claim abandonment/regret,
- model cost per routed batch.

Key rates:

- feed → open,
- open → save,
- save → claim,
- alert → open,
- alert → claim,
- claim → regret,
- suppressed → would-have-claimed estimate where measurable.

These metrics tell us whether “94 scanned · 3 worth your time” is real or just a slogan.

---

## 16. What not to copy from `one_piece`

Do not copy these implementation details literally:

- in-memory queues — Hoardr needs durable Postgres-backed projections,
- file ownership/recent-file heuristics — they are agent-coding concepts, not consumer inventory concepts,
- mid-turn agent interruption mechanics — humans need notification pacing, not agent steering,
- exact thresholds — Hoardr thresholds must be calibrated from claim/pass behavior,
- a scaling motivation based on millions of messages — Hoardr’s inventory volume is small; attention scarcity is the real problem.

Copy the architecture pattern, not the agent-specific machinery.

---

## 17. Boundary with existing engines

This feature does not create a new competing engine. It is the concrete product implementation of the boundary already defined in the taste and notification docs.

- **Supply & Judge Engine:** what is this object and is it admissible?
- **Taste & Match Engine:** how much does this person want it?
- **Fulfillment Engine:** can they actually get it home, and at what effort?
- **Attention & Pacing Engine:** should we interrupt them, and how?
- **Personal Serendipity Feed:** the durable user-facing projection where those answers become “For you.”

The feed must never re-judge legitimacy. It consumes keeper inventory and metadata after admission.

---

## 18. Suggested implementation slices

### Slice 1 — observation and state foundation

Before adding model scoring, make feed behavior measurable:

- record feed impressions and opens,
- record passes and pass reasons,
- expose seen/passed/claimed state in the feed read model,
- prevent obvious repeats.

### Slice 2 — deterministic For you v1

Build the first personal ranking without new model calls:

- hard feasibility filters,
- taste-ledger affinity,
- explicit wants/projects,
- distance/freshness,
- desire metadata (`dealShock`, `fixPayoff`, `brand`, `scrollStopper`, craft/style/tags),
- saturation penalties.

This should make `For you` meaningfully different from `Fresh` at zero marginal model cost.

**UI consolidation (landed 2026-12-10):** the Settings → Strictness section
was deleted ahead of schedule — the profile `strictnessTier` it wrote was
write-only (stored inside `physicsJson`, read by nothing server-side; the
matching path uses the separate `want`/`project` `strictnessTier`). The
feed's Chill / Picky / Full Raccoon dial is now the single strictness
control — on `Fresh` it filters the browse, and when `For you` ships its
value becomes the persona/mode input to the user brief (§6). Do not
reintroduce a second strictness surface.

### Slice 3 — durable personal feed projection *(deferred — see header note)*

Build this slice only when Slices 1–2 prove deterministic scoring has plateaued, or when attention policy (Slice 4) needs precomputed routing decisions. Until then, `user_listing_state` is the only durable artifact and scoring happens at read time. When it lands:

Move from query-time ranking to stored per-user feed entries:

- routed rows with provenance and reasons,
- lifecycle states,
- meaningful-update handling,
- backfill for onboarding/projects/profile changes.

### Slice 4 — attention policy *(owned by NOTIFICATION_ENGINE per DECISIONS.md 2026-12-10)*

Separate quiet feed inclusion from interruption:

- alert urgency score,
- attention budget,
- digest versus push decisions,
- fatigue and ignore-rate feedback.

### Slice 5 — batched model match scoring

Add the Jev/model rung for uncertain or high-potential matches:

- render compact user briefs,
- batch candidate scoring,
- store provenance,
- compare alert→claim against deterministic-only ranking.

### Slice 6 — conversational composition

Let Scout reason over the personal shortlist for pairing, bundling, trip planning, and repair tradeoffs. This is on-demand reasoning, not routine feed infrastructure.

---

## 19. The one-sentence feature definition

**Build a durable, auditable, per-user “picked for you” queue over keeper inventory, where cheap deterministic rules do most of the work, richer models resolve taste uncertainty, and only high-value time-sensitive matches are allowed to interrupt the user.**
