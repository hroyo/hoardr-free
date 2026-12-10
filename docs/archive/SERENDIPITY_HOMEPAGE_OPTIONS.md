# SERENDIPITY_HOMEPAGE_OPTIONS — Decision Document

> **ARCHIVED 2026-12-10 — superseded by [`docs/SERENDIPITY_FEED.md`](../SERENDIPITY_FEED.md).** Retained as the decision record (options A–F, engines P0–P3, steering S1–S3, sequencing paths, X-algorithm appendix). Read for archaeology, never implement against it.

**Status:** decision-aid, not a spec · 2026-12-10 · lays out every coherent way to build the Finds homepage feed, with honest costs, so the cofounders can reason and pick.

Companion docs:
- [`SERENDIPITY_FEED_BRAINSTORM.md`](./SERENDIPITY_FEED_BRAINSTORM.md) — the 9 browsing paradigms (UX vocabulary this document builds with)
- [`SERENDIPITY_PERSONAL_FEED.md`](./SERENDIPITY_PERSONAL_FEED.md) — one specific architecture (per-user durable projection) analyzed here as Option D/E engine P2
- [`SERENDIPITY_DESIRE_PIPELINE_PLAN_V2.md`](./SERENDIPITY_DESIRE_PIPELINE_PLAN_V2.md) — landed supply-side metadata (the substrate every option consumes)

---

## 0. How to read this document

The homepage decision is really **three separable decisions** that get tangled together:

1. **Composition** — what the screen *is*: a scroll of cards, a sectioned front page, a visual board?
2. **Engine** — *who* the ranking is for: everyone shares one ordering, or each user gets their own? And how is it computed: deterministic code, cached projection, or model calls?
3. **Steering** — how the system learns: explicit chips/personas, implicit behavior, or swipe micro-feedback?

§2 gives six coherent **composition options** (A–F) as end-to-end buildable shapes.
§3 gives four **engine options** (P0–P3) that plug into them.
§4 gives three **steering options** (S1–S3).
§5 is the comparison matrix. §6 maps realistic sequencing paths. §7 lists the questions only you can answer.

Nothing here is mutually exclusive at the paradigm level — the point is to find the *smallest combination* that makes the homepage feel alive, then grow it deliberately.

---

## 1. Ground truth: what exists today (2026-12-10, dev-verified)

Before reasoning about options, the exact inventory position:

**Per-listing metadata (live, 351/351 scored non-curb keepers):**
- Judge/JEV: condition, functional split, friction dims, rooms, `infoGaps`, `curbAlert`, `deadlineUrgent`, handoff modes, audience nouls — GIN-indexed in `listings.attrs`
- Taste Curator: `pickerHook`, `visualSummary`, `brand` (123 text + 44 photo-only grounded), `craftTier` (healthy distribution, no collapse), `dealShock` 0–3 (141 at ≥2), `scrollStopper` 0–3 (85 at ≥2), `fixPayoff`, `aestheticStyles`, `vibeTags`, `roomContexts`, `heroPhotoIndex` (25 upgraded covers), `qualityFlags`, escalation flags
- New supply scored automatically every 5 minutes at ~$0.0015/item

**Infrastructure assets already built:**
- `taste_profiles` (embeddings + strictness policy per user), `taste-ledger` countable tags incl. desire keys
- `listing_embeddings` pgvector HNSW (currently embedding raw Craigslist text — noisy)
- Demand engine: semantic want matching, distance/fulfillment feasibility
- Feed lenses server-side: Deals / Name brands / Fixer-uppers / Weird, plus category/material/size/distance filters
- Mobile feed: lens tabs (Fresh/for_you — **for_you is currently a placebo**), chip rail, strictness dial

**Scale reality:** ~30–60 active keepers/metro/day. 351 total in dev corpus. Single-digit real users.

**The brutal fact:** with this inventory density, a user can scroll the entire day's pile in 90 seconds. The serendipity problem is not *volume filtering* — it is *trust, taste-making, and the feeling of a picky picker at work*. Every option should be judged against that fact first.

---

## 2. Composition options — what the screen is

### Option A — Enhanced Chronicle *(the better list)*

**What the user sees:** today's feed, upgraded — newest keepers first, but each card carries the desire layer: `pickerHook` tagline instead of the raw Craigslist title, hero photo chosen by `heroPhotoIndex`, brand chips, deal-shock/standout badges, quality-flag demotion. The lens chips remain the steering.

**Build cost:** *small* — client rendering only. Data is already on the wire (`desire` payload landed on `/v1/supply/listings` + detail). Maybe 1–2 days of mobile work.

**Strengths:**
- Fastest path to a visibly smarter feed; every card immediately reads better
- Zero new architecture; zero risk; fully reversible
- Teaches you whether desire metadata actually changes browsing behavior before you invest in engines

**Weaknesses:**
- Ordering is still dumb chronology — a ds:3 kettle at position 40 is invisible
- Does not deliver "94 scanned · 3 worth your time" — it is a better pile, not a picker
- The chrome is already crowded (lens tabs + 4 desire lenses + category + distance + strictness); adding badges makes cards richer but the rail no smarter

**Verdict:** not an end state, but almost certainly the correct *next step regardless* — every other option reuses these card components.

---

### Option B — Shelf Front Page *(the editorialize-deterministic homepage)*

**What the user sees:** a sectioned front page instead of one scroll — horizontal shelf rows with headers: **Today's Deals** · **Name Brands** · **Worth Fixing** · **Weird & Wonderful** · **Just Dropped** · then the full chronological pile below the fold. Shelves hide dynamically when empty (the brainstorm's ≥3 rule).

**Build cost:** *small-medium* — all four shelf queries already exist server-side as lenses. The work is a homepage-composition endpoint (one roundtrip returning all shelves, or parallel lens calls) + mobile section rendering on top of Option A cards. No new infrastructure at all.

**Strengths:**
- Makes the pile *legible* — the user's mental model shifts from "Craigslist clone" to "curated thrift racks" in one glance
- Solves the small-inventory problem honestly: shelves adapt to whatever exists today
- Fully deterministic, zero marginal cost, fast, cacheable
- The natural home for future supply modalities (Digital Drops shelf, Services shelf) — the everything-free mission's navigation shape

**Weaknesses:**
- Shelves are *universal*, not personal — everyone's front page is identical. The personal-picker feeling is simulated by editorial voice, not real
- Same item appears in multiple shelves + chronology — needs dedup discipline or it feels repetitive at small inventory
- Shelf ordering/staleness rules become a product surface of their own

**Verdict:** the strongest *shared* homepage shape per unit of work, and the structural backbone most other options end up using anyway.

---

### Option C — Metro-Curated Edition *(the morning paper)*

**What the user sees:** a hero section at the top — **"Today's 3"** with authored one-line picker notes (*"Solid walnut · zero work · porch pickup — gone by lunch"*), possibly a witty metro-level headline, then shelves/chronicle below. The voice is the product: it feels like a person sifted the pile this morning.

**Build cost:** *medium* — one shared LLM call per metro per few hours (~$0.04/day — the entire city's daily inventory fits in one context window) over `pickerHook` + `visualSummary` + desire facets, producing a curated edition (hero picks + reasoning + optional shelf annotations). Server: an edition table + generation cron + read endpoint. Client: hero rendering.

**Strengths:**
- The single highest *emotional* payoff per dollar: the "94 scanned · 3 worth your time" promise made literally visible
- Perfectly sized to Hoardr's scale reality — the one-piece-feed lesson applied at metro level where it actually fits
- No personalization infrastructure needed; works for cold-start users, guests, and shared links alike
- Creates the editorial voice that later teaches you what good curation looks like — labeled data for future per-user scoring

**Weaknesses:**
- One metro = one voice: the Fixer and the Curator get the same hero picks (mitigable — the curator can consciously diversify)
- Staleness cadence needs care: regenerate on new inventory, not just wall-clock, or the 3rd open of the day feels dead
- Authored notes can hallucinate emphasis — needs grounded-input discipline (feed it only verified facts)

**Verdict:** the best *brand-defining* option. Cheap, distinctive, demos beautifully. Combines with B naturally (C is B + a hero block).

---

### Option D — Personalized For-You Feed *(the picky-picker-mine)*

**What the user sees:** the `for_you` lens stops being a placebo — a ranked feed scored against *their* life: taste-ledger affinities, strictness posture, wants/projects, vehicle/size feasibility, distance, saturation suppression (no second dining tables), pass history. Explicit reasons on cards ("*solid wood · matches your living room · 8 min away*").

**Build cost:** *medium-large, depends entirely on engine choice* (§3). The honest version of the critique from the PERSONAL_FEED review applies: **score at read time, persist only state** — the durable projection is premature at this scale. Minimum viable pieces:
1. `user_listing_state` table (seen/passed/saved/claimed/suppressed) — the durable part
2. Pass/save interaction in the client (**does not exist today** — this is a full interaction feature, not a shim)
3. Query-time deterministic scoring in the read model (~40 rows — milliseconds)
4. Saturation suppression from claims

**Strengths:**
- The real moat: the only option where the feed *improves with use* and switching costs compound
- Saturation suppression alone is the highest emotional-payoff rule in the whole design space ("it remembers!")
- The pass/save interaction vocabulary is required no matter what engine you eventually choose — building it is never wasted

**Weaknesses:**
- **Cold-start paradox at tiny inventory**: with 40 items/day and no history, personal ranking is barely better than good universal ranking — the differentiation only emerges over weeks of feedback
- Danger of over-filtering a sparse pile: hide 15 of 40 items and the feed feels empty, not smart. Personal ranking should mostly *re-order*, not remove (strictness dial already owns removal)
- Largest scope of the deterministic options; easy to over-build (the full projection architecture is the documented trap)

**Verdict:** the correct *destination*, questionable as the *first* build. Its interaction layer (pass/save/state) is universally needed; its ranking only pays off once feedback density exists.

---

### Option E — Hybrid Front Page *(hero + shelves + personal reorder)*

**What the user sees:** C's authored hero at top, B's shelves in the middle — but shelf *ordering* and chronicle *ranking* quietly personalized by D's deterministic signals. Personalization is felt, not labeled: the feed never says "for you," it just keeps being right.

**Build cost:** additive — B + C first, then D's state ledger and re-ranking as a third increment. This is a **composition of options**, which is exactly why sequencing (§6) matters more than picking one.

**Strengths:** each layer independently valuable, independently shippable, independently reversible. No Frankenstein risk if the layering rule is respected: *shared structure, personal ordering*.

**Weaknesses:** the accumulation risk is real — three systems means three staleness/caching stories. Needs the discipline that personalization re-orders within shelves rather than adding personal shelves.

---

### Option F — Visual Taste-Board *(the magazine/masonry)*

**What the user sees:** image-first masonry grid, minimal text — `heroPhotoIndex`-optimized covers, aesthetic clustering ("these five things share a world"), tap through to detail. Paradigm 5 from the brainstorm made concrete.

**Build cost:** *medium* — masonry layout is straightforward; the *interesting* version (aesthetic clustering via `aestheticStyles`/`vibeTags`/embedding similarity) requires the listing-embedding re-embed (`desireEmbeddingText` — planned but not done).

**Strengths:** maximum browse pleasure; the strongest differentiation from every other marketplace UX; great for style-driven categories (furniture is 40%+ of inventory).

**Weaknesses:** worst information density for practical filtering; consumables/tools/utilitarian inventory photograph badly and dominate a visual board negatively; accessibility and senior-friendliness suffer (your users are actively tuning large-text/haptics UX right now — the audience signal cuts against image-only browsing).

**Verdict:** a strong *mode* or future tab, weak as the primary homepage. Defer unless visual identity is the founding differentiator you care most about.

---

## 3. Engine options — who the ranking is for

These plug into the compositions above. Listed cheapest to most expensive.

### P0 — Universal deterministic *(shared ordering, $0)*
One ordering for everyone, computed from desire facets alone: dealShock/scrollStopper-weighted freshness, quality-flag demotion. **Cost: a SQL ORDER BY.** This is the baseline everything else must beat — and it is *undefeated* right now, because even today's feed doesn't do it (pure chronology). **Build this first no matter what**: it is one read-model change, and it makes Fresh meaningfully better in an afternoon.

### P1 — Query-time personal deterministic *(per-user ordering at read, $0)*
Per-user score computed in SQL/code at request time over the small candidate set: taste-ledger tag overlap, want/project match, feasibility (size/vehicle), distance, saturation penalty, strictness posture. State (pass/save/claim) read from `user_listing_state`. **No projection, no router, no backfill machinery** — at ~40 candidates the math is trivially cheap. Always works even if every model is down. *This is the engine the PERSONAL_FEED critique converged on; it is the right size for the next 6–12 months of scale.*

### P2 — Durable per-user projection *(stored scored rows per user×listing)*
The PERSONAL_FEED doc's core architecture. Necessary **only** when scoring becomes expensive/async (model calls) or when the notification engine needs precomputed routing rows for delivery decisions (push/digest — that trigger now lives in `NOTIFICATION_ENGINE.md`, per DECISIONS.md 2026-12-10). Building it for deterministic scoring is pure overhead — the same computation is free at read time. **Defer until P3 arrives.** When it does arrive, the schema should be informed by whatever P1 learned in production.

### P3 — Batched model match scoring *(Jev-style personal match, ~$0.0002+/pair)*
Borderline/high-potential user-item pairs scored against a rendered user brief in batch. Real cost is tiny even at scale; the *honest* constraint is value: deterministic rules absorb ~90% of discrimination at this inventory density. Becomes interesting when (a) feedback density is high enough that deterministic affinities plateau, or (b) taste questions are genuinely relational (*"pairs with your credenza"*). Also the natural home for the **relax-strictness-for-treasure** judgment no rule captures.

**Explicit non-option for now:** per-user conversational/Agent-Harness scoring in the feed path — that belongs in Scout/Ask-Hoardr on demand, exactly as the PERSONAL_FEED doc says.

---

## 4. Steering options — how the system learns

### S1 — Explicit controls only *(today's model)*
Chips, lenses, strictness dial, wants. Pros: predictable, senior-legible, no creepiness. Cons: burden of steering is entirely on the user; most never touch anything.

### S2 — Implicit behavioral learning *(the quiet picker)*
Opens, dwell, re-opens, claims, and explicit pass/save feed the taste ledger and suppress/boost automatically. Requires the `user_listing_state` ledger + interaction vocabulary. Pros: zero user effort; the "it remembers" magic. Cons: needs the interaction UX built first; implicit signals are noisy at low volume — needs conservative weights.

### S3 — Swipe micro-steering *(Tinder-for-treasure)*
Right=interested, left=pass-with-implicit-reason, up=save. Paradigm 7 of the brainstorm. Pros: highest feedback bandwidth per minute; fun; solves cold-start fast. Cons: gamification changes the emotional register of the product (browsing becomes verdict-passing — arguably *against* the relaxed serendipity feel); seniors + swipe dexterity is a real tension; cards need a gesture surface that doesn't fight scroll.

**Honest note:** S2 is near-mandatory infrastructure for any personalization. S3 is an optional accelerant worth prototyping only after S2 exists, and possibly as a mode ("train your picker") rather than the default browse.

---

## 5. Comparison matrix

| | build cost | marginal $ | personal | works cold-start | teaches you | main risk |
|---|---|---|---|---|---|---|
| **A — Enhanced chronicle** | 1–2d client | $0 | no | yes | whether desire metadata changes behavior | still a pile, not a picker |
| **B — Shelf front page** | few days | $0 | no | yes | which shelves users actually open | universal, repetitive at low inventory |
| **C — Metro-curated edition** | ~1 wk | ~$0.04/day/metro | no (shared) | yes — best cold-start of all | what good curation IS (labeled data) | staleness cadence; single voice |
| **D — Personal For-You** | 2–4 wk incl. interaction layer | $0 (P1) | **yes** | weakly — needs feedback density | everything: the moat data flywheel | over-filtering sparse inventory; over-building |
| **E — Hybrid** | additive | as summed | yes, quietly | yes | composition discipline | three staleness stories |
| **F — Visual board** | ~1–2 wk | $0 (+ re-embed) | clustering, not personal | yes | whether imagery drives opens | utilitarian inventory looks bad; accessibility |
| **P0 — universal ranking** | hours | $0 | — | yes | baseline everything must beat | none — do it regardless |
| **P1 — query-time personal** | days once state exists | $0 | yes | degrades gracefully to P0 | whether personalization lifts claim rate | premature without feedback density |
| **P2 — durable projection** | weeks of machinery | $0 | yes | — | (infra, not product learning) | building it before it's needed |
| **P3 — model match** | medium, needs P2 | ~$0.0002/pair | yes, deepest | — | taste questions rules can't answer | solving a problem deterministic handles |

---

## 6. Coherent sequencing paths

Three defensible paths — the real decision is which one matches your priorities:

### Path 1 — "Editorial first" *(fastest to a distinctive product)*
**A → P0 → B → C → then decide.** Cards get smart, ordering gets smart, shelves make it legible, the metro edition gives it a voice. At the end you have a distinctive, demoable, cold-start-proof homepage in ~2–3 weeks with zero personalization risk. Personalization (D/P1) joins afterward as shelf re-ordering once real users generate feedback. *Best if: you want maximum product surface change per week before external users arrive.*

### Path 2 — "Flywheel first" *(fastest to the moat)*
**A → S2 interaction layer (pass/save/state) → P1 → D.** Accept a thinner homepage temporarily in exchange for the data flywheel spinning earliest. Every week of feedback data compounds; the earlier passes exist, the earlier personalization is real. *Best if: you believe personalization IS the product and editorial voice is garnish. Cost: the homepage feels similar to today for several weeks.*

### Path 3 — "Both, honestly sequenced" *(recommended)*
1. **A + P0** — better cards + universal smart ordering (days, independent)
2. **S2 minimum**: pass + save + `user_listing_state` + implicit open tracking (the interaction vocabulary everything needs)
3. **B** shelves — structural homepage upgrade riding existing lenses
4. **C** metro edition — the voice; simultaneously generates labeled curation data
5. **P1/D quietly**: personal re-ordering of shelves + saturation suppression — no new surface, just increasingly right ordering
6. **P2/P3** only when feedback density proves deterministic has plateaued

The key property of path 3: **every step is independently shippable, independently reversible, and no step's work is invalidated by the next.** It also front-loads the two things with hard dependencies everywhere else (desire rendering, the state/interaction layer) and back-loads the two things with premature-optimization risk (projection machinery, model scoring).

---

## 7. Questions only you can answer

1. **Is the homepage shared or mine?** The emotional core of the brand: a beloved metro institution (*"the morning paper for free stuff"*) pushes toward C-first. A personal picker (*"your agent already sifted it"*) pushes toward D-first. These are different companies at the margin — though path 3 converges them.
2. **What should a brand-new user's first open feel like?** If "instantly curated" — C/B carry it. If "spookily attentive within a week" — D's flywheel matters more.
3. **How much do you trust editorial voice vs. user agency?** Heavy curation (C) commits to a tone-of-voice the product must sustain forever. Pure steering (S1) commits to users doing work.
4. **Is freshness or quality the heartbeat?** Inventory at 40/day means freshness is scarce — does the homepage celebrate *new* (chronicle/just-dropped energy) or *best* (hero/shelves energy)? This is a feel decision, not an architecture decision.
5. **Swipe or no swipe?** S3 is a brand-register decision (game vs. magazine) more than a UX decision.
6. **What kills the deal for seniors?** You are actively tuning haptics/large-text/scroll chrome right now — whichever option wins must survive that audience. F and S3 carry the most tension there; B/C carry the least.

---

## 8. One-paragraph position (for the record)

If forced to commit today: **Path 3, with C as the personality bet**. Rationale: at 40 listings/day the filtering problem is solved the day desire metadata renders honestly; what is scarce is *voice* and *memory*. The metro edition creates voice for $0.04/day and doubles as training data; the state ledger creates memory and doubles as the moat's foundation. Personalization should arrive the way great service arrives — quietly, as re-ordering, never as a settings page — once the flywheel has something to chew on. The durable projection and model scoring are real but premature: build them when the feedback data says deterministic has plateaued, not before.

---

## Appendix A — Validation from X's open-sourced For You algorithm

*Analysis of [`xai-org/x-algorithm`](https://github.com/xai-org/x-algorithm) (2026 release) — the actual production For You feed code, reviewed 2026-12-10.*

### How X actually builds the feed

1. **Per-request assembly, not precomputed projection.** Even at hundreds of millions of users, X does not maintain durable per-user feeds. Every request runs `home-mixer` fresh: hydrate viewer context → fetch candidates from parallel sources → score → adjust → select top-K → filter → blend → serve. The strongest possible evidence that query-time scoring (P1) is the correct architecture and the durable projection (P2) is premature at any scale smaller than X's — which is every scale.
2. **What IS durable is user state, not scores**: engagement history (the model's main input), blocks/mutes, and **posts already seen and served** — recorded as a side effect after each response. Exactly the `user_listing_state` ledger design this document proposes.
3. **Multi-action prediction, explicitly combined.** The Phoenix transformer never predicts one "relevance" number. It predicts per-action probabilities — `favorite · reply · repost · share · dwell` positive, `not-interested · mute · block · report` negative — combined as `Score = Σ weight_i × P(action_i)`, where weights scale *predicted probabilities*, not raw engagement counts.
4. **Post-score adjustments**: author-diversity decay (each subsequent same-author post multiplied down), out-of-network discount, **new-author boost** (low-impression authors lifted toward a target position), then DPP diversity reordering over embeddings.
5. **Ranking and visibility are separate systems.** Whether a post *can be shown* (safety labels, blocks, takedowns) is decided by a different subsystem, applied after ranking. Ranking never re-adjudicates admissibility.
6. **Monetization is a blending layer, never a ranking input.** Ads, Who-to-Follow, and prompts are interleaved downstream of organic scoring at controlled positions.
7. **Candidate isolation in scoring**: posts cannot attend to each other in the transformer — a score depends only on user×post, never on batchmates, making scores consistent and cacheable.

### What validates Hoardr's direction

| X design decision | Hoardr consequence |
|---|---|
| Per-request assembly at max scale | **P1 (query-time scoring) confirmed**; durable projection (P2) stays deferred until async model scoring exists |
| Durable state = seen/served/engagement, never scores | `user_listing_state` ledger is the correct and sufficient persistence |
| Multi-action value model | Hoardr's action spread is even more meaningful: `P(open) · P(save) · P(claim) · P(pass) · P(regret)` — a regretful claim is *negative* value, inexpressible in single-number ranking. Score components should be shaped as separable outcome predictions even in deterministic form |
| Negative actions heavily weighted | Pass-with-reason is the highest-value feedback signal to capture in the interaction layer |
| Author-diversity decay | **Category-diversity decay**: don't let 8 mattresses fill a 40-item feed — trivially cheap deterministically at this scale |
| New-author boost | **New-giver boost**: first-time givers get a visibility lift — a supply-side growth mechanic hiding in a ranking rule |
| Out-of-network discount | **Trust-tier weighting**: first-party verified posts vs anonymous external ones |
| Ranking/admission separation | Already Hoardr's architecture: the Judge decides admissibility upstream; the feed never re-judges — validated boundary |
| Ads in a blending layer | Hoardr's entire business model is buyer-paid giveaway distribution — sponsored slots must live downstream of organic ranking. Write it into the design before the first dollar arrives |

### What does NOT transfer

1. **Retrieval is a non-problem.** X needs in-memory post stores, two-tower indexes, and cluster-based discovery because candidates number in the millions. Hoardr's *entire active inventory* is the candidate set — zero retrieval infrastructure needed. The biggest architectural divergence, entirely in Hoardr's favor.
2. **The objectives are almost opposite.** X optimizes dwell and engagement — success is the user staying in the feed *longer*. Hoardr's promise is *"94 scanned · 3 worth your time"* — success is *less* time-to-treasure. X-style engagement weights imported wholesale would actively damage the product: a dwell-optimized Hoardr feed would bury urgency and reward endless pile-browsing. This is why the attention budget (§4 of `SERENDIPITY_PERSONAL_FEED.md`) is genuinely novel territory — X has no use for one.
3. **Inventory mortality has no X analog.** Posts don't get claimed; listings disappear. Urgency dynamics (curb FCFS, deadlines, gone-detection, race intensity) are a dimension X never models.

**Net:** X is a strong vote for Path 3's architecture — per-request scoring, durable state-not-scores, explicit multi-outcome value model, diversity adjustments, monetization as a blending layer — with the explicit caveat that Hoardr's objective function (claim success × attention scarcity) is its own invention, not engagement maximization.
