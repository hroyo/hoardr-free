# Finds Homepage — Serendipity & Browsing Paradigms Brainstorm

> **ARCHIVED 2026-12-10 — superseded by [`docs/SERENDIPITY_FEED.md`](../SERENDIPITY_FEED.md).** Retained as the UX-vocabulary record (9 browsing paradigms, personas, shelves, composition rules). Read for archaeology, never implement against it.

**Updated 2026-12-10 · Vocabulary & design-space reference.** Explores all possible human browsing/shopping experiences for the Finds homepage — anchored in Hoardr's mission (*an exchange for everything free: objects, digital drops, services, agent-to-agent*).

> **Section freshness map (2026-12-10):**
> - **Canonical vocabulary — §1–§3:** the serendipity equation, the 9 browsing paradigms, and the composition rules remain the shared language for feed work. Decision-making uses this vocabulary in [`SERENDIPITY_HOMEPAGE_OPTIONS.md`](./SERENDIPITY_HOMEPAGE_OPTIONS.md).
> - **Stale snapshot — §4:** the codebase audit predates the Tier-1.5 desire pipeline landing. "Tier B trapped in `structuredAttributesJson`" is no longer true — `craftTier`, `aestheticStyles`, `roomContexts`, `vibeTags`, `visualSummary`, `dealShock`, `scrollStopper`, `brand`, `heroPhotoIndex` etc. now live in `listings.desire_profile` + GIN-mirrored `attrs` (see `docs/archive/SERENDIPITY_DESIRE_PIPELINE_PLAN_V2.md` §3). Signal-health observations about JEV's own dims remain useful context.
> - **Stale snapshot — §5:** the strength ranking and "biggest bang" sequence are superseded by `SERENDIPITY_HOMEPAGE_OPTIONS.md` §1 ground truth + §6 sequencing paths.
> - **Partially landed — §6:** the wish-list arrived earlier than expected — `retailValueBand`/`dealShock`, `brand`/`makerTier`, `unusualness`→`scrollStopper`, `apartmentFootprint`, `fixPayoff`, `supplyModality`/`agentActionable` all shipped in the desire profile. Still open: `mustGoByAt`/`raceIntensity` urgency, `originTrustTier`, relational user-context joins, and non-object modality facets beyond the enum slot.
> - **Answered — §7:** the open questions are reframed as founder decisions in `SERENDIPITY_HOMEPAGE_OPTIONS.md` §7.

Companion docs:
- [`docs/SERENDIPITY_HOMEPAGE_OPTIONS.md`](./SERENDIPITY_HOMEPAGE_OPTIONS.md) — the decision document this brainstorm feeds
- [`docs/SLIDER_FILTER.md`](../SLIDER_FILTER.md) — persona-based friction filtering & honesty contract
- [`docs/TASTE_MATCH_ENGINE.md`](../TASTE_MATCH_ENGINE.md) — personal "bend-over" utility equation & closed-spine + open-descriptors split
- [`docs/JEV_QUESTION_AUDIT.md`](../JEV_QUESTION_AUDIT.md) — live JEV battery health, functional split, and gap ledger
- [`docs/VISION.md`](../VISION.md) — long-term "everything free" & exchange horizon

---

## 1. Mission Anchor & the $0 Serendipity Paradox

Hoardr's north star is an exchange for **everything free** — physical objects, digital giveaways/credits/compute, eventually services, skills, and surplus capacity — cleared across both humans and agents.

Right now, the **Finds homepage** is the human front door: a **serendipity engine** (*"Free stuff you didn't know you ABSOLUTELY needed"* / *"Doomscrolling, fixed"*).

### Why shopping at $0 is fundamentally different from e-commerce
In normal marketplaces, **price** does 80% of the cognitive work — `$15` vs `$650` instantly communicates craft, condition, brand, and audience. In a $0 market, price disappears. Every listing carries the same `$0` tag, so browsing becomes a judgment of personal **bend-over utility** (`TASTE_MATCH_ENGINE.md` §2):

> **Serendipity = Personal Pull** *(aesthetic resonance, craft, surprise, utility, "wait — someone is giving THAT away?!")* **− Personal Friction** *(repair, cleaning, hauling, wasted-trip risk, social awkwardness)*

Because two people assign **opposite signs** to the exact same fact — a broken commercial espresso machine thrills a Fixer and repels a Curator — a great homepage cannot be a single universal quality ranking. It has to make browsing feel pleasurable, editorial, and effortlessly steerable toward *your* taste and *your* moment.

---

## 2. All Human Browsing & Serendipity Paradigms

Personas are a strong mental model for *friction tolerance*, but there are at least **eight distinct human browsing paradigms** worth considering for the Finds homepage. Each answers a different human question and creates a different emotional rhythm.

---

### Paradigm 1 — Picker Personas (*"Who is sifting the pile for me?"*)

*Explored in [`docs/SLIDER_FILTER.md`](../SLIDER_FILTER.md).*

- **The feeling:** Choosing an expert picker with a clear point of view. Instead of toggling 10 filters, you pick a named tolerance bundle — **Curator**, **Fixer**, **Parent**, **Curb Runner**, **Minimalist / No-Car**, **Pro / Maker** — and every risk/effort/logistics floor moves together in that persona's direction.
- **Core insight:** Nobody is "less picky"; people are picky along *different axes*.
- **Strengths:**
  - Maps cleanly onto JEV's multi-axis friction/risk/fulfillment outputs.
  - Instantly understandable in one tap; honors arbitrage ("show me the gambles" is first-class, not a defect).
  - Can be both declared and learned from claims/passes.
- **Tensions / watch-outs:**
  - Can feel like a static *identity box* rather than a shopping pleasure — the same person is a Curb Runner on Saturday morning and a Curator on Tuesday night.
  - Strictly answers *"how much work/risk will I accept?"*, **not** *"what delights my eye?"* (mixing style into persona breaks both).
- **Powered by JEV levers & metadata generation needed:**
  - *Already live (Tier A — client-ready):* `conditionGrade`, `functionalStatus`, `mechanicalOrPowered`, `renovationEffort`, `cosmeticEffort`, `cleanability`, `environmentExposure`, `handoffSetting`, `sizeClass`, `weightClass`, `carryCrew`, `infoGaps`, `wearUndisclosed`.
  - *Already measured, promote from Tier B:* `craft_tier`, `setup_hidden_cost`, `disassembles`, `fragility`, `take_all_required`, `frictionSignals.exitDifficulty`.
  - *New per-listing metadata to generate:*
    - **JEV `Choice`/`Score` (ingest):** `fixComplexity` / `salvageROI` (`easy_part_swap | cosmetic_upcycle | specialist_repair | parts_harvest_only`) so **Fixer** mode surfaces high-payoff repairs instead of broken landfill; `apartmentFootprint` (`tiny | compact | standard | oversized`) distinct from vehicle `sizeClass`.
    - **Vision-LLM Producer (ingest):** `brand` / `makerTier` (lets **Curator** & **Fixer** spot high-value makers instantly).
    - **Deterministic / System:** `originTrustTier` (`first_party_verified | external_detailed | curb_anonymous`) and user-side `personaFitInference` derived from claim/pass patterns in `taste_profiles`.
  - *Feed-time LLM call:* **None** — pure deterministic predicate/scoring over cached listing attrs (zero latency, drag/tap instant).

---

### Paradigm 2 — Moods, Missions & "Playlists" (*"What kind of hunt am I in the mood for right now?"*)

- **The feeling:** Flipping Spotify playlists, radio stations, or curated thrift-store racks — zero identity commitment, pure session energy.
- **Example homepage modes / pills:**
  - **Just Dropped** — beat the crowd; highest freshness + fast handoff.
  - **No-Catch Gems** — turnkey, works, clean, solid craft, zero blind spots.
  - **Worth Fixing** — high craft / solid wood / pro gear paired with repair or cosmetic work (real arbitrage, not broken junk).
  - **Upgrade My Space** — high aesthetic/craft signal (`heirloom_designer`, `solid_craft`, `sculptural_statement`).
  - **Grab on Foot** — `hand_carry`, light, `plug_and_play`, close by.
  - **Weird & Wonderful** — collector pieces, eclectic/quirky, sculptural, conversation starters.
  - **Curb Radar** — live outdoor `curbAlert` piles & FCFS drops.
  - *(Future "everything free" tabs)* **Digital Drops** (free credits/compute/coupons) · **Free Services & Help** · **Agent-Claimable**.
- **Strengths:**
  - Makes the feed immediately *fun* and varied — invites repeat daily opens ("let's check Weird & Wonderful today").
  - Naturally absorbs future supply modalities (digital, services, events) without redesigning the navigation.
  - Combines *pull* (what's exciting) and *friction* (how easy) in human language.
- **Tensions / watch-outs:**
  - At small metro inventory (~30–80 active listings/day), too many narrow moods produce sparse or overlapping lists. Needs smart thresholds or dynamic shelf availability (only show a mood if it has ≥3 keepers today).
- **Powered by JEV levers & metadata generation needed:**
  - *Already live (Tier A — client-ready):* `freshnessHeatScore`, `curbAlert`, `handoffSetting`, `sizeClass`, `audienceCollector`, `functionalStatus`, `infoGaps`, `itemOutdoors`.
  - *Already measured, promote from Tier B:* `craft_tier`, `aesthetic_style`, `silhouette`, `setup_hidden_cost`, `layerB.vibeTags`.
  - *New per-listing metadata to generate:*
    - **JEV `Score` / `Noul` (ingest):** `unusualness` / `scrollStopper` (`0..3` — powers **Weird & Wonderful**); `supplyModality` (`physical_object | curb_pile | digital_perk | service_or_skill | experience | consumable`) + `agentActionable` (`auto_claimable | human_approval | external_only`) for future **Digital Drops / Services / Agent-Ready** tabs; `broadAppeal` vs `hyperNiche` noul.
    - **Vision-LLM Producer + optional comp lookup (ingest):** `retailValueBand` (`everyday | nice_score | major_find | holy_grail`) + `brand` — powers a **"Big Value Finds"** / **"Deal Shock"** mood.
    - **Deterministic / System:** `mustGoByAt` / `raceIntensity` (combines post age + FCFS + desirability + live tap velocity) for **Just Dropped / Moving Fast**.
  - *Feed-time LLM call:* **None for core moods** (deterministic query + dynamic visibility when count ≥ 3). Optional batch LLM tagger if you want seasonal/pop-up moods (*"Rainy Weekend Projects"*, *"Backyard Season"*).

---

### Paradigm 3 — Editorial Front Page / Curated Shelves (*"What's actually good today?"*)

- **The feeling:** Opening a beloved morning newspaper or an Apple App Store "Today" tab — finite, curated, authored by an observant picker (*"94 scanned · 3 worth your time"*).
- **Example homepage structure:**
  - **Top Hero / Today's Standouts (3–5 items):** The highest-signal finds in your city right now, each with a 1-line picker note (*"Solid walnut · zero work · porch pickup"*).
  - **Horizontal Editorial Shelves:** *"Solid Craft (No Flatpack)"*, *"Just Hit the Curb"*, *"Quick Grabs Under 15 Min"*, *"Projects Worth the Sweat"*, *"For Your [Living Room] Project"*.
  - **Below the fold:** The full live chronological pile for people who want to dig.
- **Strengths:**
  - Solves cold-start and blank-canvas anxiety — the picker's intelligence is **visibly felt in 2 seconds** before the user taps any filter.
  - Naturally delivers Hoardr's core promise (*"already sifted"*), making the product feel alive even with 40 local listings.
  - Ideal container for LLM-curated groupings (since an entire city's daily inventory fits in one context window).
- **Tensions / watch-outs:**
  - Needs freshness discipline so shelves don't feel stale on the 3rd open of the day ("seen" suppression or live rotation).
  - Must not bury fast-moving new drops under static editorial blocks.
- **Powered by JEV levers & metadata generation needed:**
  - *Already live (Tier A — client-ready):* `conditionGrade`, `functionalStatus`, `handoffSetting`, `freshnessHeatScore`, `photoQuality`, `curbAlert`, `infoGaps`.
  - *Already measured, promote from Tier B:* `craft_tier`, `layerB.visualSummary`, `layerB.vibeTags`, `layerB.claimsVerified`.
  - *New per-listing metadata to generate:*
    - **Vision-LLM Producer (ingest):** `pickerHeadline` — a 6–10 word human-voiced hook (*"Solid walnut mid-century credenza, clean drawers"*) + `standoutReason` (1 sentence explaining *why* it's notable, not salesy) + `editorialPhotogenicity` (`0..3` so hero slots never pick an ugly dark thumbnail).
    - **Deterministic / System:** `scannedVsKeptStats` per metro/window (*"94 scanned · 3 worth your time"* real ledger count), `userSeenIds` suppression so shelves stay fresh across opens.
  - *Feed-time / Periodic LLM call:* **City-level Editorial Curator pass (scheduled every 1–3h per metro, cached for all users in that city — pennies/day!).** Reads the ~50–120 active listings' compact structured lines (`title` + `attrs` + `visualSummary` + `vibeTags`) in **one LLM call** and outputs: (1) `Today's 3–5 Standouts` with custom picker notes, and (2) 2–3 dynamic thematic shelves (*"Three real-wood pieces in the Mission today"*, *"Weekend garage scores"*).

---

### Paradigm 4 — Spaces & Life-Scenes (*"Where would this live in my life?"*)

- **The feeling:** Walking through IKEA rooms or browsing Pinterest boards instead of Craigslist taxonomy trees (`furniture.surface.console_table`).
- **Example scenes:**
  - **Spaces:** *Living Room · Home Office · Kitchen & Coffee · Bedroom · Entryway · Patio & Plants · Workshop · Nursery*
  - **Life Chapters / Bundles:** *Just Moved In · New Baby · New Pet · Hosting / Entertaining · Studio Apartment · Weekend Maker*
- **Strengths:**
  - Humans picture *where an object goes*, not what database category it belongs to.
  - Bridges serendipity browsing directly into Hoardr's **Projects / Standing Wants** (*"Save to my Living Room project"*).
  - Unlocks multi-item serendipity ("these 3 items are all for a home office and within 2 miles of each other").
- **Tensions / watch-outs:**
  - Some great free finds are cross-room or non-room (bikes, electronics, collectibles, digital credits, services). Works best as a **lens/shelf** alongside other modes, not the sole taxonomy.
- **Powered by JEV levers & metadata generation needed:**
  - *Already live (Tier A — client-ready):* `bundleAffinityKeys`, `audience*` (`infantChild`, `pet`, `professional`, `senior`, `teen`), `canonicalCategory` (`plants_garden`, etc.).
  - *Already measured, promote from Tier B:* `tasteSpine.room_context` (already 10 rooms!).
  - *New per-listing metadata to generate:*
    - **JEV multi-label `Noul` upgrade (ingest):** Today `room_context` is a single `Choice` (so a lamp or chair gets forced into *one* room). Making `room_context` multi-label (or keeping runner-ups ≥ 0.2 like `secondaryKinds`) lets a vintage side table appear in *both* Living Room and Bedroom.
    - **JEV parallel `Noul`s (ingest):** `lifeScene_*` (`moving_in`, `hosting_entertaining`, `small_space_studio`, `backyard_summer`, `creative_studio`, `new_baby`, `new_pet`) for chapter-based browsing.
    - **Deterministic / System:** User-side **Project/Want join** on the feed (match active listings against the user's open Projects so a card can badge *"Fits your Home Office project"*).
  - *Feed-time LLM call:* **Optional (on-demand or per-project):** A lightweight **Room-Cohesion / Bundle Pass** when a user taps into a Space or Project (*"Here are 3 items currently available that work together for a moody home office — all in one pickup loop"*).

---

### Paradigm 5 — Visual Taste-Board / Aesthetic Magazine (*"Does this look like my world?"*)

- **The feeling:** Flipping Depop, Are.na, Cosmos, or a curated thrift magazine — **image-first, low text, high tactile vibe.**
- **Concrete mechanics:**
  - Photo-dominant 2-column masonry or tall editorial cards (relying on `aspectRatio` + `dominantHex` already on photos!).
  - Tactile filter bar focused on *eye & craft*:
    - **Craft:** *Heirloom & Solid Craft* vs *No Flatpack*
    - **Material / Palette:** *Warm Wood · Black & Chrome · Natural / Rattan · Ceramic & Glass · Bold Color*
    - **Vibe / Silhouette:** *Mid-Century · Minimalist · Industrial · Sculptural · Compact / Slim*
    - **Open Vibe Chips** *(from `layerB.vibeTags`)*: clickable emergent tags like `#tapered_legs`, `#cast_iron`, `#boucle`, `#wabi_sabi`.
  - Quiet micro-badges over/below the photo carry JEV's honesty receipts (`Solid wood · Works`, `Curb · 12m ago`, `Ask if it works`) without turning the card into a Craigslist wall of text.
- **Strengths:**
  - Highest **browsing pleasure** ("pleasure to browse" = visual delight, not reading 4-line scraped descriptions).
  - Makes users *feel* like the app understands aesthetic taste, not just utility.
- **Tensions / watch-outs:**
  - Free-stuff photos are often messy (`photoQuality=poor`). Needs graceful handling — e.g., visually promote `photoQuality=clear` items in visual mode, or flag/dim blurry shots honestly instead of making the grid look broken.
  - `aesthetic_style` currently has G6 risk (confident-wrong picks — see `JEV_QUESTION_AUDIT.md`) until validated with the `other`-option variant.
- **Powered by JEV levers & metadata generation needed:**
  - *Already live (Tier A — client-ready):* `photoQuality`, `material`, photo `dominantHex` / `aspectRatio` / `thumbhash`.
  - *Already measured, promote from Tier B:* `craft_tier`, `aesthetic_style`, `color_palette`, `surface_finish`, `silhouette`, `layerB.vibeTags`.
  - *New per-listing metadata to generate:*
    - **JEV battery refinement (ingest):** Add honest `other` escape (Test D in `JEV_QUESTION_AUDIT.md`) on `aesthetic_style` / `color_palette` / `surface_finish` / `silhouette` to eliminate confident-wrong taste badges; add `visualAppeal` / `aestheticMagnetism` `Score` (`0..3`, distinct from `photoQuality` legibility — measures whether the *object itself* is visually compelling).
    - **Vision-LLM Producer (ingest):** `heroPhotoIndex` (which of the 1–4 listing photos is the cleanest hero shot, since CL photo #1 is often blurry or a box!) + tighter preferred-bank normalization on `vibeTags` so clickable chips cluster cleanly (`tapered_legs`, `boucle`, `chrome_cantilever`).
    - **Image / Vision Embedding (ingest, cheap):** A visual embedding (`CLIP` / multimodal embed of the hero photo) to enable instant **"Visually similar to this photo"** exploration without waiting for an LLM.
  - *Feed-time LLM call:* **None** for grid browsing & tag filtering (instant). Optional visual-similarity vector lookup on *"More like this look."*

---

### Paradigm 6 — Living Conversational Lenses (*"Prompt-as-Filter"*)

- **The feeling:** Talking to a brilliant personal picker who immediately reshapes your feed — and lets you pin that lens as a living tab.
- **Why this is Hoardr's unfair advantage:** As documented in `TASTE_MATCH_ENGINE.md` §1, city-scale inventory is tiny (~30–80 new listings/day, ~150–400 active). The entire structured metro inventory fits inside **one LLM context window**. That means a filter does *not* have to be limited to SQL checkboxes.
- **Example lenses (tap a starter prompt or type your own):**
  - *"Warm wood pieces that fit a Honda Fit"*
  - *"Something sculptural to contrast my mid-century walnut desk"*
  - *"Things I can fix in an afternoon and keep forever"*
  - *"Zero-effort upgrades for a tiny studio apartment"*
  - *"Stuff my dog or toddler would love, smoke-free only"*
  - *(Future)* *"Free AI/cloud credits or local workshops this weekend"*
- **Strengths:**
  - Handles **relational taste** (*contrast, pairing, juxtaposition, room cohesion, trip bundling*) that deterministic filters and vector similarity can never express.
  - Bridges the browsing feed and **Scout** seamlessly — you don't have to leave the feed to describe a nuanced desire; a saved lens becomes a persistent tab on your homepage.
- **Tensions / watch-outs:**
  - Latency & cost if run per scroll; best triggered deliberately (tap/save a lens → cached rerank for the session, refreshed when new inventory lands).
  - Needs transparent feedback ("Showing 9 of 64 local finds · why each matched") so it doesn't feel like a black box.
- **Powered by JEV levers & metadata generation needed:**
  - *Already live (Tier A — client-ready):* Full `catalogProjection.attrs` (hard SQL pre-filters like geo, freshness, vehicle cap).
  - *Already measured, promote from Tier B:* `tasteSpine` + `layerB.visualSummary` (the single most important field here — gives the reranker visual eyes over 60–100 items in ~1,200 tokens!) + `layerB.vibeTags` + `layerB.claimsVerified`.
  - *New per-listing metadata to generate:*
    - **Vision-LLM Producer (ingest):** Keep `visualSummary` dense, factual, and calibrated (object + exact silhouette + material + color + condition cue + brand if visible) so the reranker never hallucinates visual details; add `styleContrastHints` or `pairingNotes` only if needed (the reranker can usually infer contrast directly from `visualSummary` + `color_palette` + `surface_finish`).
    - **Deterministic / System:** A **Lens Compilation Schema** storing a saved lens as `{ hardSqlFilter, naturalLanguagePrompt, cachedListingScores, refreshedAt }` so pinned lenses feel instant on return and only re-score delta listings as new supply arrives!
  - *Feed-time / Query-time LLM calls:*
    1. **Lens Compiler (fast small LLM, once on lens creation):** Parses user's prompt into deterministic SQL hard-gates (`maxSizeClass`, `cleanability`, `distance`) + the subjective rerank brief.
    2. **City Reranker (1 Chat LLM call over ~30–80 pre-filtered listings):** Returns ranked `listingIds` + a **1-line personalized "why this fits your lens"** string per card (*"Matte-black steel arc lamp — sharp modern contrast to warm walnut"*). For >80 active listings, JEV skims compact 1-liners down to top 20 first (`TASTE_MATCH_ENGINE.md` §4 progressive disclosure).

---

### Paradigm 7 — In-Feed Micro-Steering (*"Zero-Config, Teach as You Scroll"*)

- **The feeling:** Spotify Discover / TikTok taste-shaping, minus the opaque algorithm. You never open a filter menu; you just react to real items as you browse, and the feed visibly reshapes itself around you.
- **Concrete mechanics:**
  - Subtle, fast card actions (long-press, swipe, or compact inline affordance):
    - **More like this** *(vibe / craft / category)*
    - **Less like this** → 1-tap reason chip: *Not my style* · *Too bulky / heavy* · *Too much work* · *Already have one* · *No flatpack*
  - Visible, reversible feedback bar: *"Hiding flatpack & heavy-repair items · Undo"* or *"Noted: you've been grabbing solid-wood pieces — switch to Curator?"*
- **Strengths:**
  - Zero upfront friction — users hate maintaining 12 switches, love pointing at objects and saying *"yes, more of that"* / *"ugh, never this."*
  - Feeds directly into Hoardr's existing **Countable Taste Ledger** (`packages/core/src/domains/demand/taste-ledger.ts`), which already separates style passes (`neg` on style tags), physics passes (`logisticsBias`, `conditionBias`), and saturation (`already_have` without penalizing taste!).
- **Tensions / watch-outs:**
  - Over-eager hiding can shrink a small local feed to empty. Should prefer **soft demotion / reranking** by default and hard-hide only explicit vetoes ("never show mattresses / broken items").
- **Powered by JEV levers & metadata generation needed:**
  - *Already live (Tier A — client-ready):* `countableTags()` in `taste-ledger.ts` (already counts category, subcategory, material, cleanability, renovationEffort, functionalStatus, cosmeticEffort, handoff, environment, audience).
  - *Already measured, promote from Tier B:* `craft_tier`, `aesthetic_style`, `color_palette`, `surface_finish`, `silhouette`, `room_context`, `layerB.vibeTags` — **critical!** Right now `STYLE_TAG_DIMENSIONS` in `taste-ledger.ts` is wired for `style/craft/color/silhouette/finish`, but none of them are promoted into `listings.attrs` yet, so "Not my style" barely has style tags to penalize!
  - *New per-listing metadata to generate:*
    - **JEV / Producer alignment (ingest):** Promote Tier-B taste spine + normalized preferred-bank `vibeTags` into `listings.attrs` so every tap/pass folds onto rich, countable aesthetic tags (not just `furniture.seating`).
    - **User-side Taste Profile (`taste_profiles`):** `for_you` scoring function in `browseLocalInventory` that actually reads `tagWeightsJson` + `physicsJson` + `constitutionJson` (currently `for_you` is identical to `fresh`!) and returns a deterministic `whyForYou` tag explanation (*"Matches your taste for solid wood + zero work"*).
  - *Feed-time LLM call:* **None on tap/scroll** (pure deterministic tag-weight math for instant feedback). Optional **JEV `Noul` memory-gate + periodic Constitution Synthesizer** (after N signals, summarizes the ledger into readable rules the user can inspect/toggle: *"You avoid flatpack and broken electronics; you love solid wood & mid-century"*).

---

### Paradigm 8 — Spatial Radar / "Right Around Me" (*"What treasure is 5 minutes away right now?"*)

- **The feeling:** Treasure-hunt map + real-time local radar. Free stuff is hyper-local and perishable; discovering a solid-wood side table sitting on a porch **4 blocks from you** triggers an emotional response a list never replicates.
- **Concrete mechanics:**
  - Toggleable map/list view or a "Right Nearby" spatial strip.
  - Pins visually distinguish **Guaranteed/Held** (first-party or porch-held) vs **Live Curb Race** (`curbAlert` / `curb_fcfs` pulsing with freshness).
  - Quick corridor filters: *Walking distance (hand-carry)* · *10-min drive (car fit)* · *Along my commute*.
- **Strengths:**
  - Unmatched for spontaneous pickup conversion and `curbAlert` / `curb_fcfs` thrills.
  - Makes logistics friction instantly intuitive (distance + size + handoff in one glance).
- **Tensions / watch-outs:**
  - Privacy boundaries: scraped/first-party listings carry approximate neighborhood coordinates, not exact street addresses until claimed — pins must stay intentionally coarse/neighborhood-clustered.
  - Doesn't apply to future digital/remote-service freebies (those belong in non-spatial lenses).
- **Powered by JEV levers & metadata generation needed:**
  - *Already live (Tier A — client-ready):* `latitude`/`longitude`/`neighborhood`, `distanceMeters`, `curbAlert`, `handoffSetting`, `itemOutdoors`, `sizeClass`, `freshnessHeatScore`.
  - *Already measured, promote from Tier B:* `frictionSignals.loadingAccess` (driveway/garage vs street parking/narrow stairs), `disassembles`.
  - *New per-listing metadata to generate:*
    - **JEV `Noul` / Regex (ingest):** `locationPrecision` (`exact_cross_street | neighborhood_only | city_wide | remote_digital`) so the map knows whether to drop a tight curb pin, a fuzzy neighborhood halo, or omit from the map; `pickupWindowUrgency` (`gone_today | this_weekend | flexible`) extracted from giver text (`"must go by 5pm"`).
    - **Deterministic / System:** `estimatedGoneProbability` (decay curve combining `curb_fcfs` + post age + `craft_tier` + live tap/claim heat); optional user-side **saved anchors** (home / work / commute corridor) and coarse **walk/drive ETA buckets** (`<5 min walk`, `<10 min drive`).
  - *Feed-time LLM call:* **None** — pure PostGIS spatial query + deterministic pin classification.

---

### Bonus Paradigm 9 — The Live Picker Feed ("Receipts-First Transparency")

Not a separate tab — rather a **cross-cutting layer that upgrades every paradigm above**:

- **The feeling:** The picker is standing beside you whispering 2–3 sharp, honest observations on every card (*"Solid oak · Works · Porch pickup"* or *"Powered · Ad doesn't say if it works"* or *"Curb pile · Posted 14m ago"*).
- **Why it matters:** Today in `FindsPage.tsx`, cards show **zero JEV intelligence**. Even with the best filter UX in the world, if cards look like plain Craigslist rows, users don't *feel* why Hoardr is magical. Showing JEV's receipts directly on the card turns every scroll into proof of taste and honesty — and makes every filter click visibly legible.
- **Powered by JEV levers & metadata generation needed:**
  - *Already live (Tier A — client-ready):* `conditionGrade`, `functionalStatus`, `mechanicalOrPowered`, `renovationEffort`, `cleanability`, `handoffSetting`, `sizeClass`, `material`, `infoGaps`, `wearUndisclosed`, `curbAlert`, `environmentExposure`.
  - *Already measured, promote from Tier B:* `craft_tier`, `setup_hidden_cost`, `layerB.claimsVerified` (top 1–2 verified facts), `layerB.vibeTags` (top 1–2 chips).
  - *New per-listing metadata to generate:*
    - **Deterministic Pill Formatter (client/API — zero LLM):** A strict priority ranker that picks the **max 3 most decision-relevant pills** per card (never badge soup!), adapting to the active persona/mood (e.g., for *Parent*, surface `Smoke/pet-free` + `Washable`; for *Curator*, surface `Solid craft` + `Zero work`; for *Fixer*, surface `Solid wood` + `Needs repair`). Always renders `infoGaps` honestly (`Ask if it works`, `Photos show more wear`).
    - **Vision-LLM Producer (ingest, optional):** `oneLineVerdictNote` — a single ultra-crisp 8–12 word picker whisper (*"Real walnut frame; cushions look clean, porch pickup"*) verified against `claimsVerified` so cards read like a human curator wrote them.
  - *Feed-time LLM call:* **None** — 100% precomputed at ingest + deterministic pill selection per user mode.

---

### Master Generation Map: What Runs When & Cost Shape

| Paradigm | Tier A Ready Today? | Needs Tier B Promoted? | New Ingest Metadata (JEV / Vision Producer) | Feed-Time LLM Call? |
|---|---|---|---|---|
| **1. Picker Personas** | Mostly yes | `craft_tier`, `setup_hidden_cost`, `exitDifficulty` | `fixComplexity`, `apartmentFootprint`, `brand` | **None** (instant client/SQL) |
| **2. Moods / Playlists** | Partially | `craft_tier`, `silhouette`, `vibeTags` | `unusualness`, `retailValueBand`, `supplyModality`, `agentActionable` | **None** (instant SQL + dynamic thresholds) |
| **3. Editorial Front Page** | Low (needs copy + taste) | `craft_tier`, `visualSummary`, `vibeTags` | `pickerHeadline`, `editorialPhotogenicity`, `scannedVsKeptStats` | **1 shared call / metro / 1–3h** (cached for all users) |
| **4. Spaces & Life-Scenes** | Low | `room_context` | Multi-label `room_context`, `lifeScene_*` nouls, Project join | **None** (optional on-demand bundle pass) |
| **5. Visual Taste-Board** | Low (photos only) | Full `tasteSpine` + `vibeTags` | `other`-escape on taste dims, `visualAppeal`, `heroPhotoIndex`, image embed | **None** (vector lookup for visual similarity) |
| **6. Conversational Lenses** | Pre-filters only | `visualSummary` + `tasteSpine` + `vibeTags` | Dense `visualSummary` + Lens Compiler / delta cache | **Yes — 1 rerank call per lens creation / delta refresh** |
| **7. In-Feed Micro-Steering** | Partial (coarse tags) | Full `tasteSpine` + `vibeTags` into `attrs` | Wire `for_you` SQL/scorer to `taste_profiles` | **None on tap** (optional periodic Constitution summary) |
| **8. Spatial Radar** | Mostly yes | `loadingAccess`, `disassembles` | `locationPrecision`, `pickupWindowUrgency`, `estimatedGoneProbability` | **None** (PostGIS + deterministic decay) |
| **9. Receipts-First Cards** | High (unused today!) | `craft_tier`, `claimsVerified`, `setup_hidden_cost` | Deterministic 3-pill ranker; optional `oneLineVerdictNote` | **None** (instant) |

---

## 3. How Paradigms Compose (Avoiding Frankenstein UI)

The cleanest homepage architectures don't bolt all 8 paradigms onto one screen. They separate **three orthogonal jobs**:

1. **The Front Door (Instant Serendipity — Zero Clicks):**
   Choose **one** primary framing:
   - *Option A (Editorial + Moods):* A compact **Curated Shelf** on top (*"Today's Standouts"*) + **Mood/Mission Pills** (*Just Dropped · No-Catch · Worth Fixing · Upgrade My Space · Curb Radar*) steering the live feed below.
   - *Option B (Visual Magazine + Spaces):* A photo-first **Visual Grid** with **Space / Vibe** lenses (*Living Room · Solid Craft · Warm Wood · Quick Grabs*) and an unobtrusive **Picker Mode** pill.
   - *Option C (Persona-First + Living Lenses):* A prominent **Picker Mode** selector (*Curator / Fixer / Parent / Curb Runner / Custom*) that tunes friction/risk globally, paired with **Taste / Mood / Saved Prompt Lenses** for what you want to see right now.
2. **The Steering Surface (Coarse, Human-Voiced):**
   One obvious place to tune **friction tolerance** (Persona or Dial) + 2–3 high-frequency mid-scroll toggles (`Fits my car`, `Clean & ready`, `Near me`, `No flatpack`).
3. **The Card & Passive Learning (Always On):**
   Visible JEV evidence pills on every card + lightweight **More like this / Less like this** micro-steering + one-tap entry into **Living Conversational Lenses** (Scout).

---

## 4. Codebase Metadata Audit — What JEV Already Provides

*⚠️ Pre-V2 snapshot (2026-12-09). The "Tier B trapped" table below is historical: the desire pipeline landed and promoted these fields (under `desire_profile` naming — `craftTier`, `aestheticStyles`, `roomContexts`, `vibeTags`, `visualSummary` — plus fields this audit didn't anticipate: `dealShock`, `scrollStopper`, `brand`, `retailValueBand`, `fixPayoff`, `heroPhotoIndex`, `photoClarity`→`photoQuality`, `supplyModality`). Read it for what signals *exist*, not where they live — for current ground truth see `SERENDIPITY_HOMEPAGE_OPTIONS.md` §1.*

Grounded directly in `packages/core/src/ports/llm/jev-judge-model.ts`, `listing-producer.ts`, `packages/contracts/src/domains/catalog.ts`, `catalog-projection.ts`, `match-search.ts`, and `apps/mobile/src/components/pages/finds/FindsPage.tsx`.

### Current feed reality check
- `For you` and `Fresh` in `FindsPage.tsx` currently execute the **exact same newest-first SQL query** (`browseLocalInventory` ignores `lens`).
- Feed cards currently surface **none** of the JEV facets (only title, description, source, neighborhood, category, quantity, and a static `free` chip).
- The `StrictnessDial` (Chill / Picky / Full Raccoon) is the only consumer of JEV facets on the feed today.

### Tier A — Already live in `catalogProjection.attrs` (already arriving on the mobile client)

| Group | Fields Available on Client Today | Direct Browsing / Filter Use |
|---|---|---|
| **Condition & Work** | `conditionGrade` (`new`→`poor`), `functionalStatus` (`working\|partial\|not_working\|not_specified`), `mechanicalOrPowered`, `cosmeticEffort` (`none`→`salvage`), `renovationEffort` (`zero_work`→`heavy_restoration_or_salvage`) | Core split between *Curator* / *No-Catch* and *Fixer* / *Worth Fixing*. |
| **Hygiene & Home Env** | `cleanability` (`hard_to_sanitize`→`wipe_or_dishwasher`), `environmentExposure` (`pet_smoke_free_stated`, `pets_present`, `smoke_or_odor`, `outdoor_or_damp_stored`) | Core lever for *Parents*, allergy-sensitive users, and clean-ready filters. |
| **Logistics & Handoff** | `sizeClass` (`hand_carry\|car_fit\|truck_required`), `dimensionsCm`, `weightClass`, `carryCrew`, `handoffSetting` (`curb_fcfs`, `porch_held_contactless`, `driveway_or_garage`, `inside_home_entry`, `public_meetup`), `itemOutdoors`, `curbAlert`, `value.logisticsEffortScore`, `value.freshnessHeatScore` | *Grab on Foot*, *Fits My Car*, *Contactless Only*, *Curb Radar*, solo-safety filtering. |
| **Trust & Blind Spots** | `infoGaps` (`function_unstated`, `lot_contents_unstated`, `condition_undersold`, `image_text_conflict`, `evidence_thin`), `wearUndisclosed`, `photoQuality` (`poor\|legible\|clear`) | *"Zero blind spots"* vs *"Show me the gambles"*; honest card receipts; visual-grid quality gating. |
| **Category, Material & Audience** | `itemType` (11 canonicals + 50 leaves + `secondaryKinds`), `material` (11 values incl. `solid_wood` vs `veneer_laminate` vs `particle_board`), `quantityShape` (`single_item\|pair\|set\|lot\|pile`), `audience*` (`infantChild`, `collector`, `professional`, `senior`, `teen`, `pet`), `giftPitched`, `bundleAffinityKeys` | *No Particle Board*, *Pairs & Sets*, *Kids / Pets / Collector / Pro*, room/project affinity. |

### Tier B — Already measured by JEV + Layer-B Producer, but TRAPPED in `verdicts.structuredAttributesJson`

These are already paid for and computed on verdicts, but **not yet promoted into `catalogProjection.attrs` or hydrated onto the feed**:

| Trapped Field | Vocabulary Already Measured | High-Leverage Unlock |
|---|---|---|
| **`tasteSpine.craft_tier`** | `heirloom_designer`, `solid_craft`, `everyday_decent`, `budget_flatpack`, `diy_salvage` | **#1 taste/quality separator in free stuff** — separates real craft from IKEA Lack / disposable clutter. |
| **`tasteSpine.room_context`** | `living_room`, `dining`, `bedroom`, `home_office`, `kitchen_coffee`, `entryway`, `nursery_kids`, `patio_garden`, `garage_workshop`, `hobby_creative` | Immediate **Spaces / Room Browsing** without complex taxonomy mapping. |
| **`tasteSpine.aesthetic_style`** | 15 styles (`mid_century`, `scandinavian`, `minimalist`, `japandi_wabi`, `industrial`, `bauhaus_brutalist`, `art_deco`, `boho_organic`, `eclectic_quirky`, `utilitarian_generic`, …) | Visual taste filters & *"More like this style"* *(note `JEV_QUESTION_AUDIT.md` G6: validate `other`-option precision before hard-gating)*. |
| **`tasteSpine.color_palette`** | 12 palettes (`warm_wood`, `dark_wood`, `light_wood`, `black_charcoal`, `white_cream`, `earth_tone`, `brass_gold`, `chrome_steel`, `bold_color`, …) | Visual palette filters & contrast pairing. |
| **`tasteSpine.surface_finish`** | 10 finishes (`matte`, `glossy`, `natural_raw`, `woven_rattan`, `upholstered_plush`, `leather_patina`, `metal_brushed`, `ceramic_stone`, `distressed`, `painted`) | Tactile browsing & style cohesion. |
| **`tasteSpine.silhouette`** | 7 forms (`sleek_low_profile`, `sculptural_statement`, `clean_geometric`, `plush_bulky`, `ornate_detailed`, `compact_slim`, `modular_stackable`) | Small-space friendly (`compact_slim`, `sleek_low_profile`) & statement-piece discovery (`sculptural_statement`). |
| **`tasteSpine.setup_hidden_cost`** | `plug_and_play`, `heavy_assembly`, `wall_mount_or_drill`, `hardwired_or_plumbed`, `needs_part_or_consumable` | Catches **"free puppy" traps** (missing charger, needs mattress) and renter deal-breakers (hardwired/plumbed). |
| **`tasteSpine.disassembles` / `fragility` / `take_all_required`** | `already_disassembled\|yes_easy\|no_rigid`; `rugged\|standard\|fragile_glass_ceramic`; boolean `take_all_required` | Real-world haul & disposal-trap protection. |
| **`layerB.vibeTags`** | 3–6 JEV-verified open `snake_case` descriptors (`tapered_legs`, `boucle`, `chrome_cantilever`, `cast_iron`, `mushroom_lamp`) | Clickable open taste chips, serendipity clustering, "more like this vibe." |
| **`layerB.visualSummary`** | 15–20 word literal visual description of the photos | Gives LLM editorial shelves & conversational lenses visual eyes over 60+ items cheaply. |
| **`layerB.claimsVerified`** | Atomic JEV-verified factual statements | Crisp, trustworthy card evidence bullets. |
| **`frictionSignals`** *(derived)* | `exitDifficulty`, `fitCriticality`, `loadingAccess` | Protects casual browsers from white-elephant disposal traps (free pianos, giant sectionals). |

### Quick Persona / Mood → JEV Lever Mapping

| Persona / Mood | Pull Up (↑) | Filter / Push Down (↓) |
|---|---|---|
| **Curator / No-Catch Gems** | `craft_tier ∈ {heirloom_designer, solid_craft}`, `condition ≥ good`, `renovationEffort ∈ {zero_work, light_prep}`, `functionalStatus=working`, `setup_hidden_cost=plug_and_play`, `photoQuality=clear` | `budget_flatpack`, `infoGaps` non-empty, `wearUndisclosed`, `hard_to_sanitize` |
| **Fixer / Worth Fixing** | (`craft_tier ∈ {heirloom_designer, solid_craft}` OR `material=solid_wood` OR `audienceProfessional`) **+** (`functionalStatus ∈ {not_working, partial, not_specified}` OR `cosmeticEffort ∈ {moderate, heavy}`) | `budget_flatpack`, low-craft broken items |
| **Parent / Baby & Kids** | `audienceInfantChild` OR `room_context=nursery_kids`, `cleanability ≥ machine_washable`, `environmentExposure=pet_smoke_free_stated`, `functionalStatus=working` | `smoke_or_odor`, `outdoor_or_damp_stored`, `hard_to_sanitize`, `wearUndisclosed` |
| **Curb Runner / Just Dropped** | High `freshnessHeatScore`, `handoffSetting ∈ {curb_fcfs, porch_held_contactless}`, `curbAlert=true`, `itemOutdoors=true`, close distance | `inside_home_entry`, older listings |
| **No-Car / Small Space** | `sizeClass=hand_carry` (or `disassembles=yes_easy`), `weightClass=under_10kg_light`, `carryCrew=one_person`, `silhouette ∈ {compact_slim, sleek_low_profile}`, `setup_hidden_cost=plug_and_play` | `truck_required`, `hardwired_or_plumbed`, `take_all_required`, high `exitDifficulty` |
| **Design / Treasure Hunter** | `craft_tier=heirloom_designer`, `silhouette=sculptural_statement`, `audienceCollector`, rich `layerB.vibeTags`, user's preferred style/palette/finish | `aesthetic_style=utilitarian_generic`, `budget_flatpack`, `photoQuality=poor` |
| **Maker / Pro** | `audienceProfessional`, `canonicalCategory=materials`, `room_context ∈ {garage_workshop, hobby_creative}`, `craft_tier=diy_salvage`, `material ∈ {solid_wood, metal}` | generic everyday household clutter |

---

## 5. Grounded Codebase Strength Ranking — What We Can Actually Pull Off Today

*⚠️ Pre-V2 snapshot: the rankings below assumed Tier-B fields were still trapped and `for_you` unwired — the desire landing moved several paradigms up (shelf filters `deals`/`brands`/`fixers`/`weird` are live server-side and on the client chip rail). Superseded for planning purposes by `SERENDIPITY_HOMEPAGE_OPTIONS.md` §1 + §5; retained here as the paradigm-by-paradigm readiness reasoning.*

Grounded in real measured battery output (`artifacts/battery-review-dev.md` — 22 dev listings, 1,145 answers, 7.2% flag rate, 0 gated-off dims), DB schema (`packages/db/src/schema/{supply,demand}.ts`), API routes (`apps/api/src/routes/{supply,demand}.ts`), Agent Chat tools (`apps/api/src/agent-chat/tools.ts`), and `ListingDetailPage.tsx` / `FindsPage.tsx`.

### A. Empirical JEV Signal Health (Real Numbers, Not Vibes)

| Reliability Tier | Measured Signals (`artifacts/battery-review-dev.md`) | What This Means for the Homepage |
|---|---|---|
| **Rock-Solid Today (0–2 / 22 flagged)** | **`room_context` (0/22 — 22/22 populated!)**, `audience_*` (0–1/22), `item_condition` (1/22), `material` (1/22), `setup_hidden_cost` (1/22), `take_all_required` (1/22), `broken_stated` (1/22), `item_kind` (2/22), `quantity_shape` (2/22), `weight_class` (2/22), `works_stated` / `partially_working_stated` (2/22), `handoff_*` / `env_*` / `item_outdoors` (0–2/22) | **Safe for hard UI filters, pills, and persona rules right now.** Notice how shockingly clean `room_context`, `material`, `setup_hidden_cost`, and `audience_*` already are! |
| **Usable With Care (3–5 / 22 flagged or skewed)** | `cleanability` (3/22), `fragility` (3/22), `cosmetic_effort` (4/22), `is_mechanical_or_powered` (4/22), `color_palette` (4/22), `size_class` (5/22), `disassembles` (5/22), **`craft_tier` (4/22 — *warning: 15/22 collapsed into `everyday_decent`, 3 `heirloom_designer`, 0 `solid_craft`/`budget_flatpack`*)** | Good for soft ranking and positive boosts; **`craft_tier` needs wording/calibration via `battery-variant.ts` before trusting as a hard "No flatpack" gate** (use `material` — `solid_wood` vs `particle_board`, 1/22 flagged — as the sharp proxy today!). |
| **Weak / Noisy Today (don't ship hard UI filters yet)** | `photo_quality` (**8/22** low conf — #1 noisiest), `silhouette` (**7/22** low conf — #2 noisiest), **`aesthetic_style` (2/22 flagged, *but* 19/22 collapsed into `modern_contemporary` [12] or `utilitarian_generic` [7] + known G6 confident-wrong risk)** | Do **not** build hard aesthetic-style filter pills until Test D (`other` escape + sharper contrastive defs) runs; keep as soft signals or lean on `layerB.vibeTags` instead. |

### B. Non-JEV Assets Already Built in the Repo (Often Overlooked!)

- **`layerB` producer + JEV claim verifier already runs on every non-rejected listing** (`packages/core/src/domains/judge/service.ts` L1106–1109) — already generating `visualSummary`, JEV-verified `vibeTags`, and `claimsVerified` into `verdicts.structuredAttributesJson`.
- **`taste_profiles` + `taste-ledger.ts` + `GET/PATCH /v1/demand/taste-profile`** — countable ledger with reason-routed learning (`not_my_style`, `too_far_or_heavy`, `bad_condition`, `already_have` saturation) + `applyPileSignal()` (tap +1 / gem +2) already built.
- **`want_bundles` (Projects)** — full DB schema, API (`/v1/demand/projects`), Agent Chat tools (`create_project`, `list_projects`), and Mobile UI (`ProjectsPage`) already shipped.
- **`listing_embeddings` + `wants.embedding` (1536-dim HNSW pgvector)** + **PostGIS `ST_Distance`/`ST_DWithin`** in `browseLocalInventory` — already live.
- **`listing_photos` rich visual metadata** — `width`, `height`, `aspectRatio`, `thumbhash`, `dominantHex`, `phash`, and `thumb`/`card`/`full`/`model` variants already stored.
- **`get_scan_stats`**, **`POST /v1/supply/listings/:id/dig-deeper`**, and mobile **`DigDeeperCard` / `CurbAlertNotice` / `INFO_GAP_LABELS`** (`ListingDetailPage.tsx`) — already shipped.
- **Scout (`apps/api/src/agent-chat/`)** — already wired to `browse_local_inventory`, `search_free_stuff`, `get_taste_profile`, `update_taste_profile`, `record_match_feedback`, `list_projects`, and `get_scan_stats`.

---

### C. All 9 Paradigms Ranked by Strength Today (Even If Incomplete)

| Rank | Paradigm | Readiness Today | What Works Strongly RIGHT NOW (Even While Incomplete) | Main Bottleneck / What's Missing |
|---|---|---|---|---|
| **#1** | **9. Receipts-First Cards** *(Visible Picker on Every Card)* | **95%** | **100% shippable today with zero backend/LLM work.** All key facts (`conditionGrade`, `material`, `functionalStatus`, `renovationEffort`, `cleanability`, `handoffSetting`, `environmentExposure`, `sizeClass`, `infoGaps`, `wearUndisclosed`, `curbAlert`, `audience*`) already arrive on `FindsPage.tsx`, and `docs/JEV_UI_SURFACE.md` + `ListingDetailPage.tsx` already defined the copy & precedence rules. | Promoting `setup_hidden_cost` + `layerB.claimsVerified` + calibrated `craft_tier` makes it even sharper, but v1 is ready right now. |
| **#2** | **1. Picker Personas** *(Curator · Fixer · Parent · Curb Runner · No-Car)* | **85%** | **Strongest filter UX today.** `passesStrictness()` already proves client-side view filtering. **Curator**, **Parent**, **Curb Runner**, and **No-Car** work cleanly today on rock-solid Tier-A signals (`condition`, `material`, `functionalStatus`, `cleanability`, `environmentExposure`, `handoffSetting`, `sizeClass`, `weightClass`, `audienceInfantChild`, `infoGaps`). **Fixer** works ~70% via `functionalStatus` + `cosmeticEffort` + `material=solid_wood` + `audienceProfessional`. | Promote `setup_hidden_cost` (1/22 flagged!) and calibrate `craft_tier` (currently collapsing into `everyday_decent`) so Fixer & Curator cleanly reject broken flatpack; later add `fixComplexity` & `brand`. |
| **#3** | **8. Spatial Radar / "Right Around Me"** | **80%** | **Backend & data are already strong.** PostGIS `ST_Distance`/`ST_DWithin` is live in `browseLocalInventory`, device area geolocation (`readApproximateArea`) is wired in `FindsPage.tsx`, and `curbAlert` + `handoffSetting` + `itemOutdoors` + `sizeClass` + `freshnessHeatScore` are live on the client. | Needs a mobile map/radar view (with privacy-safe coarse neighborhood pins), `loadingAccess` promoted, and real urgency (`mustGoByAt` / tap heat). |
| **#4** | **2. Moods, Missions & "Playlists"** | **70%** | **5 great moods work right now on Tier-A data:** *Just Dropped / Curb Radar* (~90%), *No-Catch / Ready to Use* (~85%), *Grab on Foot* (~85%), *Kids / Pets / Pro / Collector* (~85% — `audience_*` has 0–1/22 flags!), and *Worth Fixing* (~65%). | The *most viral* moods — **Big Value / Deal Shock**, **Weird & Wonderful**, and **Upgrade My Space** — lack `retailValueBand`, `unusualness`, and calibrated `craft_tier`. **Digital/Services** wait on `supplyModality`. |
| **#5** | **4. Spaces & Life-Scenes** *(Rooms + Projects)* | **65%** | **Hidden gem in the codebase!** `room_context` had **0/22 flags (22/22 populated cleanly)** in `battery-review-dev.md`, `want_bundles` (**Projects**) already exist end-to-end, and `audience*` + `bundleAffinityKeys` are already live. One tiny hydration PR exposes 10 clean room tabs immediately! | `room_context` is still trapped in `verdicts.structuredAttributesJson.tasteSpine` (needs promotion to `attrs` + `browseLocalInventory`), single-room only (no multi-room runner-ups yet), and user Projects aren't joined into feed cards yet. |
| **#6** | **7. In-Feed Micro-Steering** *(More/Less Like This)* | **65%** | **Deep backend plumbing is already built:** `taste_profiles`, `taste-ledger.ts` (tap/gem/reasoned-pass folding with saturation protection), and `GET/PATCH /v1/demand/taste-profile` all exist. Even with coarse Tier-A tags (`subcategory`, `material`, `cleanability`, `renovationEffort`, `audience*`), tapping *Too bulky*, *Bad condition*, or *Already have* works today. | Two gaps: (1) `lens="for_you"` in `browseLocalInventory` isn't wired to `taste_profiles` yet; (2) `STYLE_TAG_DIMENSIONS` (`style`, `craft`, `color`, `finish`, `silhouette`) aren't promoted into `listings.attrs`, so *"Not my style"* is coarse until Tier B lands. |
| **#7** | **6. Living Conversational Lenses** *(Prompt-as-Filter)* | **55%** | **All raw ingredients already exist:** `layerB.visualSummary` + `vibeTags` + `claimsVerified` already run on every keeper in `judge/service.ts`, `listing_embeddings` (HNSW) is live, and Scout already has `browse_local_inventory` + `get_taste_profile` + `list_projects`. | `browseLocalInventory` doesn't pass `visualSummary` / `vibeTags` / `tasteSpine` to the LLM yet, and there's no saved-lens compilation/cache or pinned-tab feed UI yet. |
| **#8** | **3. Editorial Front Page / Curated Shelves** | **50%** | **Deterministic v0 shelves work today** (*"Just Hit the Curb"*, *"Zero-Work Gems"*, *"Solid Wood Finds"*, *"Quick Grabs"*) plus real `get_scan_stats` (*"N scanned · M keepers"*). `layerB.visualSummary` + `claimsVerified` are already generated for an LLM curator to read. | No periodic per-metro LLM Editorial Curator job/cache, no `pickerHeadline`, no `userSeenIds` freshness rotation, and `photo_quality` is noisy (8/22 flagged) so hero-image picking isn't reliable yet. |
| **#9** | **5. Visual Taste-Board / Aesthetic Magazine** | **40%** | **Layout foundation is ready** (`listing_photos` already carries `aspectRatio`, `dominantHex`, `thumbhash`, and `card` variants), and `material` (`solid_wood`, `leather`, `glass` — 1/22 flagged) + `color_palette` (4/22) can power a lightweight v0 visual grid. | **Weakest JEV signals live here today:** `photo_quality` (8/22 low conf), `silhouette` (7/22 low conf), `aesthetic_style` (19/22 collapsed into `modern_contemporary`/`utilitarian_generic` + G6 confident-wrong risk), `craft_tier` skewed to `everyday_decent`, no `heroPhotoIndex`, no image/CLIP embeddings, and `vibeTags` aren't exposed to the client yet. |

### D. The "Biggest Bang for Minimal Work" Sequence Implied by the Codebase

If you follow the strength gradient above, **four small, mostly zero-LLM unlocks** get you ~80% of the dream homepage quickly:
1. **Ship Receipts-First Cards (#1)** — pure client work in `FindsPage.tsx` using Tier-A attrs already on the wire.
2. **Promote 4 already-rock-solid Tier-B fields into `browseLocalInventory`** — `room_context` *(0/22 flags!)*, `setup_hidden_cost` *(1/22 flags!)*, `layerB.vibeTags`, and `layerB.visualSummary` (plus `claimsVerified`). That single plumbing pass unlocks **Spaces (#5)**, sharper **Personas (#2)**, richer **Micro-Steering (#6)**, and **Conversational Lenses (#7)** all at once.
3. **Wire `For you` to `taste_profiles` + launch Picker Personas & 4–5 Tier-A Moods (#2 + #4 + #6)** — makes browsing immediately feel alive and taste-aware.
4. **Calibrate `craft_tier` + run Test D (`other`-escape) on `aesthetic_style` / `silhouette`** — unlocks the **Visual Taste-Board (#9)** and separates heirloom/solid craft from flatpack cleanly.

---

## 6. What's Missing / Wish-We-Had (Unconstrained Ideas)

Even if we don't know yet how reliably an LLM or hybrid pipeline can produce every one of these, these are the signals that would take the homepage from *"well-filtered free listings"* to *"addictive serendipity for everything free."*

### A. Missing "Desire & Gasp" Signals (Why people *stop scrolling*)
1. **Free-to-Retail Value / "Deal Shock" (`retailValueBand` / `treasureScore`)**
   - *Why:* JEV dropped `value_band` because pure-text guessing coin-flipped, yet the biggest dopamine hit in free stuff is *"Wait — that's a $600 Vitamix / Herman Miller / Le Creuset for $0?!"*
   - *Dream shape:* Vision brand/model ID + lightweight comp lookup on promising items → coarse honest band (`everyday <$30` · `nice_score $30–$150` · `major_find $150–$500` · `holy_grail $500+`). Powers a **"Big Value Finds"** shelf.
2. **Brand / Maker / Cult-Object Recognition (`brand`, `makerTier`)**
   - *Why:* Already a dormant slot in `taste-ledger.ts`. Recognizing *IKEA vs West Elm vs Herman Miller vs Makita vs KitchenAid vs Sonos vs LEGO* is the fastest human shortcut for both quality and aesthetic taste (*"Cult Brands Only"* / *"No IKEA"*).
3. **Novelty / Delight / "Scroll-Stopper" Factor (`unusualness` / `charmScore`)**
   - *Why:* JEV measures utility, condition, and style, not **surprise**. A clean beige microwave and a 1970s orange space-age mushroom lamp can score identically today — yet one makes you stop and show your friend.
   - *Dream shape:* *"Would a curious human pause on this even if they weren't looking for it?"* Powers **Weird & Wonderful / Wildcards**.
4. **Object Photogenicity / Editorial Appeal (distinct from `photoQuality`)**
   - *Why:* `photoQuality` measures legibility ("in focus, well-lit"), not aesthetic magnetism. A visual magazine feed wants to lead with visually striking items.
5. **Relational & Personal Fit (User Context Joined to the Feed)**
   - *Why:* Today `browseLocalInventory` has zero awareness of the user's **Projects**, **Wants**, **Hoard**, or **Taste Ledger**.
   - *Dream shape:* Feed cards that know *"Pairs with your Living Room project"*, *"Modern contrast to your warm wood credenza"*, or quietly dampen categories you're saturated on (`already_have`).
6. **Repair Payoff / Fixability (`fixComplexity` / `salvageROI`)**
   - *Why:* `functionalStatus=not_working` currently lumps a dead $15 plastic toaster with a $600 espresso machine needing a $12 gasket or a solid walnut dresser missing one knob.
   - *Dream shape:* Separate `easy_part_swap` / `cosmetic_upcycle` / `specialist_repair` / `parts_harvest_only` so Fixer mode surfaces high-ROI arbitrage instead of landfill.

### B. Missing Momentum, Space & Trust Signals
7. **True Urgency & Competition Heat (`mustGoByAt`, `raceIntensity`, `watcherHeat`)**
   - *Why:* `freshnessHeatScore` only measures linear TTL decay. It doesn't capture *"must be gone by 6pm today"*, *"high-value curb drop likely gone in 15 minutes"*, or live Hoardr tap/claim demand (*"5 people looking right now"*).
8. **Living-Space Footprint vs Transport Size (`apartmentFit` / `footprintClass`)**
   - *Why:* `sizeClass` measures what fits in a *vehicle*, not what fits in a *home*. A huge area rug fits in any car (`car_fit`) but won't fit a studio; a narrow console fits a tiny hallway even if it needs a hatchback.
9. **Giver Provenance & Reliability (`originTrustTier`)**
   - *Why:* First-party Hoardr neighbor (verified account, native DM) vs detailed Craigslist post vs anonymous curb pile carry very different levels of human comfort and pickup reliability.

### C. Missing "Everything Free" Mission Signals (Objects → Digital → Services → Agent-to-Agent)
Right now, JEV's `item_identifiable` gate explicitly assumes **physical objects** (`"services only"` votes `false`!). To grow the homepage cleanly into an exchange for *everything free*, we'll need a top-level **Supply Modality** axis (`physical_object` | `curb_pile` | `digital_perk` | `service_or_skill` | `experience_or_event` | `consumable_or_food`) plus cross-modal facets:

- **Digital Perks / Credits / Compute Giveaways:**
  - `redemptionFriction` (*instant code* vs *signup* vs *credit-card-on-file*)
  - `eligibilityScope` (*anyone* vs *student/startup/local/builder*)
  - `expiresAt` & `estimatedDollarValue`
- **Free Services, Skills & Time** *(e.g. haircut model call, bike tune-up, piano lesson, portrait shoot, surplus 3D-print capacity)*:
  - `serviceKind`, `deliveryMode` (*in-person* vs *remote*)
  - `timeCommitment` (*15 min* vs *half day*)
  - `credentialOrPortfolioProof` (real human skill evidence vs spam)
  - `hiddenExpectation` (*purely free* vs *portfolio consent / review / tip expected*)
- **Experiences / Surplus Events / Food:**
  - `timeWindow` (*tonight* / *this weekend*), `groupSize`, `perishability`
- **Agent Actionability (`agentActionability` / `autonomyLevel`):**
  - *The bridge from today's human feed to tomorrow's agent-to-agent exchange:* Can my personal agent claim/redeem/hold this automatically while I sleep, or does it require my one-tap approval + physical pickup? Surfacing an **"Agent can grab this"** badge or lens plants the agent-native future right inside the human browsing experience.

---

## 7. Open Questions to Narrow What We Prototype First

*Answered/reframed by `SERENDIPITY_HOMEPAGE_OPTIONS.md` §7 (questions 1–3 map onto its composition/engine/steering decisions; question 4 remains genuinely open — the `supplyModality` enum slot now exists but no non-physical supply flows). Original text retained below.*

1. **Primary front-door mental model:** Should the homepage open as **(a) Editorial Shelves + Moods**, **(b) Visual Taste-Board**, or **(c) Picker Persona + Feed** — or a blend (e.g., compact Editorial top shelf + Persona/Mood steering over a visual-first feed)?
2. **Cards first or controls first?** Putting 2–3 JEV evidence pills on every card (`Solid wood · Works · Porch`) immediately makes the picker felt even before changing any filters. How dense vs clean do we want cards to feel (`UI_GUIDELINES.md` tension)?
3. **First Tier-B unlock:** Which trapped metadata gives the biggest immediate jump in browsing pleasure — `craft_tier` + `room_context` + `setup_hidden_cost` (closed, countable) or `layerB.vibeTags` + `visualSummary` (open, expressive, great for LLM lenses)?
4. **How early do we introduce non-object modalities?** Should the homepage architecture reserve a top-level slot for *Digital Drops* / *Services* / *Agent-Claimable* now, or stay 100% physical-craft-optimized until non-physical supply actually flows?
