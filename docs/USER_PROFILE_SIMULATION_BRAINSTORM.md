# User Profile Simulation — Implicit Situation Learning Brainstorm

**Created 2026-12-10 · High-level product & matching brainstorm, not a spec.**

Explores how Hoardr can learn a user's practical situation, taste, constraints, and recipient contexts **without asking invasive demographic questions** — and how that learned model can become an inspectable, correctable simulation that the Hoardr agent uses as conversational context.

Companion docs:
- [`docs/TASTE_MATCH_ENGINE.md`](./TASTE_MATCH_ENGINE.md) — personal bend-over utility, `UserTasteDocument`, Taste Ledger, two-mode match engine
- [`docs/SERENDIPITY_FEED_BRAINSTORM.md`](./archive/SERENDIPITY_FEED_BRAINSTORM.md) — browsing paradigms, in-feed micro-steering, receipts-first transparency
- [`docs/archive/SERENDIPITY_DESIRE_PIPELINE_PLAN_V2.md`](./archive/SERENDIPITY_DESIRE_PIPELINE_PLAN_V2.md) — supply-side `SupplyDesireProfile`, `lifeChapters`, `roomContexts`, `appealBreadth`, `dealShock`, and serendipity metadata
- [`docs/SLIDER_FILTER.md`](./SLIDER_FILTER.md) — persona/friction filtering and the honesty contract

---

## 1. Core Idea

Hoardr should not try to answer invasive identity questions like:

- “Does this user have kids?”
- “Are they pregnant?”
- “Are they single?”
- “Are they poor?”
- “Do they own a pet?”
- “Are they a student?”
- “Are they moving?”

Instead, Hoardr should answer behaviorally useful questions:

- “How useful are child-compatible items likely to be to this user right now?”
- “Does this user repeatedly benefit from compact, small-space objects?”
- “Is this user currently furnishing a home office?”
- “Does this user often act as a picker for someone else?”
- “Does this user usually avoid repair, hauling, or uncertain-condition friction?”
- “Does this user have an Active Project that makes this object relevant?”

The model is therefore **not a dossier of who the user is**. It is a **working simulation of what kinds of objects are useful to them, under what circumstances, for themselves or for people they care about**.

That distinction is the foundation of this brainstorm.

---

## 2. Why Identity Inference Is the Wrong Target

The kids example is the clearest one.

A user who interacts with child-related items might be:

- a parent,
- an expecting parent,
- a grandparent,
- an aunt or uncle,
- a foster parent,
- a teacher,
- a daycare operator,
- a friend buying a gift,
- a reseller,
- a collector of vintage toys,
- someone furnishing a shared space.

Hoardr does not need to know which one is true. For ranking and conversation, it only needs to estimate:

> “How likely is this child-related object to be useful to this user or someone they care about?”

That is a much better product question, and a much safer one.

The system should therefore infer **audience affinity** and **situational usefulness**, not family status or personal identity.

Examples:

| Do not infer | Do infer |
|---|---|
| “User has kids” | “Child-compatible items sometimes have utility for this user” |
| “User owns a dog” | “Pet-related items have recurring positive utility” |
| “User is moving” | “User has an active moving/setup context right now” |
| “User is a student” | “Compact dorm-friendly items may be seasonally relevant” |
| “User is pregnant” | “Baby-related usefulness has increased recently” |
| “User is elderly / disabled” | “Low-friction, accessible, easy-carry items should be emphasized” |

This preserves serendipity, handles gifts and proxy shopping, and avoids creepy or wrong assumptions.

---

## 3. The User Profile as a Simulation Hoardr Can Think With

The demand-side profile should feel less like a hidden advertising profile and more like Hoardr's **working understanding of the user**.

A useful mental model:

> Hoardr carries a small, transparent simulation of the user into every feed-ranking and conversation decision.

That simulation should include uncertainty, provenance, recency, and user corrections. It should help the agent say things like:

- “I prioritized washable, low-friction pieces because you usually avoid projects.”
- “I included this because it fits your Active Project for the home office.”
- “I treated this as gift-relevant rather than personal taste because you shared it.”
- “I am not confident this is relevant, but it is an exceptional find outside your usual pattern.”

It should **not** encourage the agent to say:

- “Since you have kids…”
- “As a parent…”
- “Because you are moving…”
- “Because you own a dog…”

unless the user has explicitly said those things.

The profile simulation should shape the agent's reasoning quietly and cautiously. When it is surfaced, it should be phrased in terms of behavior and usefulness, not identity.

---

## 4. Five Layers of the User Model

Do not collapse all learning into one preference score. The simulation should separate at least five layers.

### 4.1 Stable Taste

Slow-changing aesthetic and material preferences.

Examples:

- solid wood over flatpack
- mid-century warmth
- industrial contrast
- sculptural or unusual pieces
- high-craft objects
- minimalist forms
- designer brands
- weird one-of-a-kind finds

This is closest to classic personalization. It changes slowly and can compound over time.

### 4.2 Practical Constraints

Stable or semi-stable friction boundaries.

Examples:

- no truck or large vehicle
- no heavy restoration
- no difficult cleaning
- no smoke/pet exposure
- small apartment footprint
- no stairs tolerance
- contactless pickup preference
- little patience for missing parts or uncertain function

These are not aesthetic tastes. A user may love the look of a broken commercial espresso machine and still never want to repair one.

### 4.3 Active Projects

**Product terminology matters: these are Active Projects, not “missions.”**

Active Projects are the strongest voluntary signal of current life context because users create them intentionally. Examples:

- “Nursery”
- “New apartment”
- “Home office”
- “Backyard”
- “Gift for Maya”
- “Workshop”
- “Kitchen upgrade”
- “Moving in”
- “Hosting”

Active Projects bridge browsing and intent. They tell Hoardr:

- what kind of supply is currently relevant,
- what counts as progress,
- when saturation has been reached,
- when a project is no longer active.

#### Lifecycle state is worth pinning

The app currently has Active Projects as a feature, but not yet a clear lifecycle such as active / completed / off. That lifecycle should become a first-class product concept because otherwise old intent will pollute personalization forever.

A minimal lifecycle worth considering:

| State | Meaning | Personalization effect |
|---|---|---|
| **Active** | User is currently working on this project | Strong positive ranking influence; proactive matching allowed |
| **Paused / Off** | User wants to keep the project but not act on it now | Retained for reference, little or no ranking influence |
| **Completed** | User considers the project done | Important for saturation and history; should stop generating new desire |
| **Expired / Stale** | No recent interaction or confirmation | Decayed influence; ask Hoardr may gently clarify if relevant |
| **Archived / Deleted** | User no longer wants it represented | Removed from active simulation, subject to normal deletion/privacy rules |

The exact state names are open. The important product rule is:

> Active Projects must not remain permanently active by accident.

Otherwise a user who finished furnishing a nursery or apartment will keep receiving nursery/apartment-weighted recommendations years later.

### 4.4 Life-Context Hypotheses

Probabilistic, cautious inferences derived from repeated behavior.

Examples:

- child-compatible utility
- pet-related utility
- small-space constraint
- serious cooking interest
- home-office relevance
- maker/workshop orientation
- frequent gifting/proxy picking

These should always remain hypotheses with confidence and decay. They should not become fixed labels.

### 4.5 Recipient / Proxy Context

A distinct dimension for objects intended for someone else.

Examples:

- a gift for a niece,
- a stroller for a friend,
- classroom items for a teacher,
- pet items for a partner,
- tools for a parent,
- baby clothes for a baby shower.

Without this layer, every gift browse corrupts the user's own taste profile. With it, Hoardr can learn sophisticated distinctions like:

> “This user sometimes picks child-related items for others, but does not personally want child items in their own home.”

That distinction is impossible if all interactions are treated as self-directed preference.

---

## 5. Behavioral Signals Worth Learning From

The strongest system combines many signals, weighted by meaning and reliability.

| Signal | What it can mean | Strength | Important caveat |
|---|---|---:|---|
| Completed pickup | Real utility survived desire, logistics, uncertainty, and effort | Very strong | Strongest evidence available |
| Claiming an item | Strong positive utility | Strong | Could still be for someone else |
| Saving / watching an item | Meaningful interest | Strong | Still weaker than a completed pickup |
| Creating an Active Project | Explicit current context | Very strong | Best non-invasive situation signal |
| Creating a standing want | Explicit desire | Very strong | Should dominate inference |
| Asking Hoardr about an item | Deep consideration | Strong | Content of the question matters |
| Expanding photos / reading details | Interest or curiosity | Medium | Could be amusement rather than desire |
| Repeated views across similar items | Meaningful pattern | Medium-strong | Better than isolated clicks |
| Sharing a listing | Interest, often proxy intent | Medium | Should not automatically count as personal taste |
| Fast skip | Weak negative | Very weak | User may not have truly seen the item |
| Passing after opening details | Medium negative | Medium | Depends heavily on reason |
| Explicit “less like this” | Strong negative for a dimension | Strong | Needs disambiguation |
| “Not for me” | Strong personal negative | Strong | Should not eliminate recipient/proxy relevance |
| “For someone else” | Recipient-context positive | Strong | Prevents corruption of personal profile |
| “Already have one” | Saturation, not dislike | Special | Suppress duplicates without harming taste |
| No-show / abandoned claim | Often logistics friction | Medium | Should not automatically punish category or style |

### Impressions are not equally meaningful

If the product cannot verify that the user actually saw a card, ignoring it should count as almost nothing. A fast scroll past an item is weak evidence. Passing after opening details, reading photos, or checking logistics is much stronger.

---

## 6. Positive and Negative Evidence Are Asymmetric

A core learning rule:

> Positive evidence is sparse but strong. Negative evidence is abundant but usually weak.

If someone completes pickup of a high chair, that is meaningful evidence that child-compatible utility exists somewhere in their life.

If they do not click on ten baby-clothing listings, that does **not** prove they have no children. Maybe:

- the photos were bad,
- the items were low quality,
- they already own enough clothes,
- the listings were shown at the wrong time,
- the user was browsing quickly,
- the user only wants exceptional finds.

Therefore:

> Absence of interaction should generally mean “do not boost,” not “actively suppress.”

Inferred disinterest should become strong only when the user repeatedly rejects **high-quality examples** of a category after demonstrably seeing them.

---

## 7. Quality-Adjusted Inference

One of the biggest traps is confusing category rejection with item-quality rejection.

A parent may ignore:

- stained baby clothes,
- incomplete toy lots,
- a broken stroller,
- a mystery curb pile of kids' stuff.

That does not mean child-related items are irrelevant. It means those particular items were bad.

The user model should interpret behavior relative to listing quality:

- Did they ignore low-quality child items but open a high-`dealShock` stroller?
- Do they ignore ordinary toys but open collectible or wooden toys?
- Do they avoid flatpack furniture but engage strongly with solid-craft pieces?
- Do they reject broken electronics generally but engage with high-ROI repairable brands?

The supply-side desire metadata matters here. `dealShock`, `visualAppeal`, `craftTier`, `qualityFlags`, `appealBreadth`, and `brandTier` provide the context needed to avoid learning the wrong lesson.

A good rule:

> Only treat avoidance as meaningful when the user repeatedly ignores high-quality examples of that kind of item.

---

## 8. The “For Someone Else” Signal Is High-Leverage

If Hoardr wants one lightweight interaction that avoids invasive demographic questions, this is it.

When saving, passing, hiding, or sharing an item, users could occasionally clarify intent in object-centric language:

- **Not for me**
- **For someone else**
- **Already have one**
- **Too much work**
- **Too bulky**
- **Not my style**

This is not asking “Do you have kids?” It is asking about the object in front of them.

Examples:

- A user with no children saves a toy kitchen for their niece.
- A minimalist user saves a stroller for a friend.
- A user who hates clutter saves puzzles for a classroom.
- A user shares pet equipment to their partner.

Without recipient context, the system may conclude:

> “This user now loves bulky child clutter.”

With recipient context, it can instead learn:

> “This user sometimes acts as a proxy picker for child-related items, but does not personally want those items in their own space.”

That is one of the most valuable distinctions the product can learn.

---

## 9. Confidence-Gated Influence

Inferred context should earn influence gradually. It should not flip the feed because of one click.

### Low confidence

Example: user opened one toy listing once.

Effect:

- mostly neutral ranking,
- occasional exploration,
- no suppression,
- no visible assumptions.

### Medium confidence

Example: user saved two child-related items and asked a detailed question about a stroller.

Effect:

- gentle reordering,
- slightly better shelf placement,
- occasional high-quality examples surfaced.

### High confidence

Example: user created an Active Project called “Nursery,” claimed a crib, and repeatedly engages with washable child furniture.

Effect:

- stronger boosts for relevant items,
- proactive alerts only for exceptional matches,
- more situation-aware copy may be used carefully.

### Explicit intent

Example: user creates a standing want or says “show me things for a nursery.”

Effect:

- hard filters and explicit matching are allowed,
- direct project-specific explanation is appropriate.

The key rule:

> Inferred context should usually reshape ranking, not hard-filter the world.

Hard exclusion should belong to explicit user vetoes or extremely strong repeated evidence.

---

## 10. Different Contexts Need Different Decay Rates

Not all learned context is equally durable.

### Slow-changing

- aesthetic taste,
- craft preferences,
- hygiene tolerance,
- vehicle/logistics constraints,
- turnkey vs repair orientation.

### Medium-changing

- pet-related utility,
- child-related utility,
- hobby interests,
- work-from-home relevance,
- cooking enthusiasm.

### Fast-changing

- moving in,
- hosting soon,
- gift shopping,
- dorm/student move-in,
- backyard season,
- holiday decorations,
- short-term home-office setup.

This means the system should not simply accumulate evidence forever. It needs recency awareness and decay.

A useful principle:

> Taste compounds slowly; Active Projects decay when inactive; temporary context must expire unless reinforced.

---

## 11. Active Projects as the Best Non-Invasive Situation Signal

Active Projects are the cleanest alternative to rude questions because they are voluntary, concrete, and useful to the user even before personalization.

A user creating:

- “Nursery”
- “New baby”
- “Home office”
- “Move-in essentials”
- “Gift for Sam”
- “Workshop”

has told Hoardr something powerful without being asked to disclose family status, pregnancy, income, household composition, or health.

Active Projects also create natural feedback loops:

- items claimed toward the project increase saturation,
- missing subgoals sharpen matching,
- completion suppresses redundant supply,
- pausing stops noise without deleting history.

### Saturation matters

A user who already claimed a crib does not need five more cribs. But they may still need:

- a crib mattress,
- washable sheets,
- a changing table,
- storage,
- a rocker.

That is project-aware utility, not generic category affinity.

The system should learn:

- what has been acquired,
- what remains missing,
- what is redundant,
- what complements already-owned pieces.

This is the demand-side mirror of pairing and contrast on the supply side.

---

## 12. Transparent Profile Simulation: “This Is What Hoardr Thinks”

The most promising trust-building direction is to make the simulation visible and correctable.

Not necessarily as a dense settings page, but as an understandable summary the user can inspect:

> “Here is what Hoardr currently thinks is useful to you.”

Possible transparent statements:

- “You tend to prefer solid-wood, high-craft pieces.”
- “You usually avoid items that need repair.”
- “You have an Active Project for your home office.”
- “You often engage with compact, small-space furniture.”
- “You have shown interest in child-compatible items, sometimes for someone else.”
- “You currently seem more interested in zero-work finds than weekend projects.”

Just as importantly, the simulation should expose **unknowns** instead of pretending certainty:

- “Hoardr does not know whether child-related finds are useful to you or someone you pick for.”
- “Hoardr does not know whether compact size matters because of your home, your vehicle, or both.”
- “Hoardr does not know whether you enjoy seeing repair projects even when you rarely pick them up.”
- “Hoardr does not know whether pet-related finds are personally relevant or gift-related.”
- “Hoardr is not sure whether your home-office project is still active.”

Unknowns should be an invitation, not an interrogation. Users can fill a gap if they want to, ignore it, or explicitly say they prefer not to answer. Filling a gap should always feel like improving the picker, not confessing personal information.

The user should be able to correct statements in natural language:

- “That was for my niece.”
- “I already finished the nursery.”
- “I moved — that project is done.”
- “I do not want repair projects right now.”
- “I like weird objects even if I never pick them up.”
- “Stop using that to personalize my feed.”
- “Forget that.”

### Correction types

Corrections need structure, not just deletion. Different corrections mean different things:

| User correction | System interpretation |
|---|---|
| “That was for someone else” | Move evidence from personal taste to recipient/proxy context |
| “This is outdated” | Decay or deactivate the hypothesis/project |
| “This is wrong” | Suppress or remove the evidence and lower confidence |
| “Only temporary” | Convert stable inference into time-bounded context |
| “Do not use this” | User-level veto on that evidence or inference |
| “I still like seeing these” | Separate browsing delight from pickup intent |

This is much better than a binary “delete data” model because users often want nuance: they may want Hoardr to remember something for gifts but not personal recommendations.

---

## 13. Conversational Use: Hoardr Should Think With the Simulation, Not Recite It

The profile simulation should act as context for Hoardr conversations.

Useful behavior:

- interpreting vague requests using known constraints,
- avoiding repeated explanation,
- noticing contradictions,
- asking lightweight clarifying questions only when necessary,
- tailoring examples and tradeoffs,
- connecting supply to Active Projects.

Example conversation shapes:

**User:** “Anything good today?”

**Hoardr internal context:**
- prefers solid craft,
- avoids repair,
- active home-office project,
- compact car,
- often likes matte black / industrial contrast.

**Good response style:**
- “A few things are worth your time. The strongest fit is a compact steel-and-wood desk lamp that matches your home-office project and needs no work.”

**Bad response style:**
- “Since you are a remote worker with a small apartment…”

The first uses the simulation without exposing invasive assumptions. The second recites a profile and can feel creepy.

### When the agent is uncertain

If the inferred context is weak or contradictory, the agent can ask an object-centric clarification:

- “Is this for your home office project, or should I treat it as a one-off?”
- “Should I remember this as a gift interest or something for your own space?”
- “Is your nursery project still active?”
- “Do you want me to keep showing high-quality repairable pieces, or only zero-work items right now?”

These are contextual questions about objects and projects, not demographic interrogation.

---

## 14. Exploration Prevents Filter Bubbles

Overfitting would kill Hoardr's serendipity promise.

If a user never interacts with child-related items, the feed should not necessarily eliminate all child-related items forever. It should usually avoid boosting ordinary child items, but still occasionally surface exceptional ones when they have broad value, high craft, or high gift relevance.

A high-end stroller, collectible toy, or mint-condition piece of child furniture may still matter because:

- the user knows someone,
- the user may soon need it,
- it has exchange or resale value,
- it is a remarkable find,
- the user's inferred context is wrong or outdated.

The feed should reserve a small exploration budget:

- a small portion of inventory outside the current inferred profile,
- biased toward high-quality or high-surprise items,
- used to test whether the model is wrong.

Exploration is not random noise. It is controlled humility.

---

## 15. Co-Occurrence Is More Meaningful Than Isolated Actions

Single actions are noisy. Repeated clusters are meaningful.

### Strong child-compatible utility pattern

- creates a nursery-related Active Project,
- saves a crib,
- asks whether a stroller folds,
- engages with washable child furniture,
- claims toy storage.

### Weak or ambiguous pattern

- opens one dollhouse because it is visually unusual,
- clicks a toy because it is funny,
- expands photos of a child item because it is a scroll-stopper.

### Gift/proxy pattern

- browses child items across different age ranges,
- shares them to someone else,
- behavior clusters around holidays or baby showers,
- does not engage deeply with pickup logistics,
- little sustained interaction afterward.

### Small-space pattern

- repeatedly opens compact furniture,
- passes large sectionals even when high quality,
- asks whether objects disassemble,
- claims items tagged small-space friendly.

The system should learn from clusters and sequences, not isolated clicks.

---

## 16. Time Pattern as Weak Context

Temporal behavior can help identify temporary context, but it should rarely update stable identity-like assumptions.

Examples:

- Toy interest in November/December may indicate gift shopping.
- Dorm-friendly items in August may indicate student/move-in season.
- Patio items in spring may be seasonal utility.
- Baby-item browsing clustered over a few days may indicate a shower gift.
- Repeated weekend engagement with repairable pieces may indicate weekend-project mode.

The best interpretation is often session-level:

> “Right now the user appears to be in gift-finding mode.”

Not permanent:

> “This user is a gift shopper.”

Temporal context should influence the current session or short-lived ranking more than the durable profile.

---

## 17. Privacy and Trust Boundaries

This system can easily become creepy if framed incorrectly. The product boundary should be explicit.

### Hoardr may infer

- usefulness of object categories,
- aesthetic taste,
- practical constraints,
- Active Project relevance,
- recipient/proxy patterns,
- temporary browsing modes.

### Hoardr should be extremely cautious about inferring

- pregnancy,
- health or disability,
- family composition,
- relationship status,
- income,
- religion,
- precise age,
- sensitive identity traits.

Even when behavioral evidence exists, the product usually does not need those labels.

### Product rules worth adopting

1. **Infer utility, not identity.**
2. **Never use inferred sensitive context for hard exclusion.**
3. **Never expose sensitive hypotheses as facts.**
4. **Let users inspect and correct the simulation.**
5. **Store provenance: why Hoardr believes something.**
6. **Allow “forget this” and “do not use this” controls.**
7. **Decay temporary context by default.**
8. **Do not sell or expose user-situation segments to buyers as identity audiences.**

That last rule matters for the ad-network side of Hoardr. Buyers may eventually want targeting, but the demand-side simulation should not become a raw sensitive-segment marketplace. Targeting should be constrained, privacy-preserving, and utility/context based rather than identity based.

---

## 18. Conceptual Learning Loop

At a high level, the learning loop is:

1. **Observe** a meaningful event: save, pass, claim, pickup, share, question, Active Project creation, correction.
2. **Interpret** it into evidence with polarity, confidence, object metadata, and context.
3. **Attribute** it carefully: personal utility, recipient/proxy utility, logistics friction, saturation, curiosity, or temporary mode.
4. **Aggregate** repeated evidence into stable taste, constraints, project state, or life-context hypotheses.
5. **Act cautiously** through ranking, shelves, explanations, and conversation.
6. **Validate** with exploration and user corrections.
7. **Decay** temporary or unreinforced context.

Important properties of evidence:

- **provenance** — what action caused it,
- **confidence** — how reliable the interpretation is,
- **recency** — when it happened,
- **decay** — how fast it should fade,
- **scope** — personal vs recipient/proxy vs project-specific,
- **reversibility** — can the user inspect and correct it.

---

## 19. Kids Example End-to-End

Imagine a user who has never mentioned children.

### Scenario A — little evidence

They scroll past several ordinary baby-clothing listings.

Correct learning:

- almost nothing changes,
- child items are not boosted,
- child items are not suppressed either.

### Scenario B — ambiguous interest

They open one beautiful vintage wooden toy because it is visually striking.

Correct learning:

- slight positive evidence for vintage/wooden objects,
- very weak evidence for child-compatible utility,
- no meaningful inference about children.

### Scenario C — project-backed intent

They create an Active Project called “Nursery,” save a crib, and ask whether a dresser is washable.

Correct learning:

- strong current child-compatible project context,
- boost relevant items,
- prioritize hygiene/safety/logistics facts,
- no need to infer or state “parent.”

### Scenario D — proxy/gift intent

They browse toys in December, share two listings, and mark one “for someone else.”

Correct learning:

- increase recipient/proxy child-gift context,
- do not strongly increase personal child-item affinity,
- use gift framing in conversation if relevant.

### Scenario E — correction

Hoardr shows: “You’ve shown interest in child-compatible items.”

User replies: “That was for my niece.”

Correct learning:

- reduce personal child-compatible weight,
- preserve recipient/proxy child-gift context,
- avoid future wording that implies parenthood,
- remember correction as explicit user guidance.

This is the kind of nuance the system needs.

---

## 20. UX Opportunities

### A. “Why this?”

A lightweight explanation layer on cards or details:

- “Fits your home-office project”
- “Solid wood and zero work, which you usually prefer”
- “High-quality outlier outside your usual pattern”
- “Similar to pieces you saved”
- “Potentially gift-relevant”

### B. Correct the simulation

Simple actions:

- “This is wrong”
- “This is outdated”
- “For someone else”
- “Do not use this”
- “Keep showing, but do not treat as a want”

### C. Project state prompts

Occasionally, when obviously relevant:

- “Is your home-office project still active?”
- “Did you finish the nursery setup?”
- “Should I pause moving-in finds?”

These questions are acceptable because they are about user-created projects, not invasive personal attributes.

### D. Transparency view

A user-facing summary could show:

- what Hoardr thinks they like,
- what friction they avoid,
- which Active Projects influence matching,
- which recipient contexts exist,
- what evidence is temporary vs stable,
- what has been explicitly corrected.

This makes the system feel like a collaborative agent rather than an opaque recommender.

---

## 21. Failure Modes to Avoid

### 1. Treating scrolling past as strong dislike

Weak exposure is weak evidence.

### 2. Treating gift behavior as personal taste

This corrupts the simulation quickly.

### 3. Confusing low quality with low category relevance

Users ignore bad listings for good reasons.

### 4. Letting temporary context become permanent

Moving, gifting, hosting, and seasonal intent must decay or complete.

### 5. Hard-filtering based on inference

Inference should generally rank, not erase.

### 6. Reciting inferred identity in conversation

Hoardr should use context, not expose it awkwardly.

### 7. Overfitting to curiosity clicks

Weird objects attract attention even when users do not want to pick them up. Browsing delight and pickup utility are related but distinct.

### 8. No saturation model

Once the user has the thing, repeated near-duplicates become noise.

### 9. No correction memory

If a user corrects Hoardr, that correction should outweigh raw behavioral inference.

---

## 22. Personalized Search Against the Transparent Portrait

The transparent portrait is useful because both sides of the market are inherently incomplete. Hoardr will never know everything about the user, the giver, or the listing. The goal is not perfect knowledge; the goal is to make good, explainable bets under uncertainty.

The wrong architecture is one giant opaque LLM call that “somehow knows” what to show. The stronger architecture is a layered search system:

1. **Hard truth first** — deterministic rules decide what is even eligible.
2. **Candidate recall second** — tags, embeddings, project queries, freshness, and outliers assemble a small candidate set.
3. **Feasibility scoring third** — deterministic friction and logistics eliminate impossible matches.
4. **LLM relational rerank fourth** — the model reasons over compact candidate cards plus the transparent user portrait.
5. **Portfolio construction fifth** — the final result set balances sure things, project accelerators, deal shocks, nearby grabs, wildcards, and recipient candidates.
6. **Attention decision last** — a good feed match is not necessarily worth a push notification.

This division matters because Hoardr's scale is unusual: local inventory is small enough that an LLM can reason over a compact shortlist, but correctness still depends on deterministic constraints. The LLM should not invent distance, vehicle fit, hard vetoes, expiration, or safety facts. It should reason about desire, fit, contrast, complementarity, uncertainty, and explanation.

### 22.1 Fit dimensions instead of one black-box score

A single personalization score hides too much. The matcher should conceptually evaluate separate dimensions:

| Dimension | Question |
|---|---|
| Taste fit | Does this match the user's aesthetic, craft, material, or weirdness preferences? |
| Active Project fit | Does it advance a currently active project? |
| Friction fit | Can the user realistically pick it up, clean it, repair it, and use it? |
| Treasure fit | Is it unusually valuable, rare, or surprising enough to overcome friction? |
| Recipient fit | Is it useful for someone else the user picks for? |
| Saturation penalty | Does the user already have enough of this? |
| Exploration value | Is it worth showing because the model may be wrong or too narrow? |
| Urgency value | Does this need immediate attention because it may disappear? |

Different surfaces weight these dimensions differently:

- **Push notification:** high project/taste fit + high urgency + low friction.
- **Serendipity feed:** taste fit + treasure fit + exploration value.
- **Active Project view:** project fit + missing-piece utility + complementarity.
- **Gift mode:** recipient fit + quality + low embarrassment risk.
- **Map/radar view:** distance + urgency + pickup feasibility.

### 22.2 Active Projects as personalized search engines

Each Active Project can compile into a small search context:

- what the project is trying to accomplish,
- what is still missing,
- what has already been acquired,
- what constraints apply,
- which objects count as progress,
- whether the project is active, paused/off, or completed.

For example, a “Home office” project might conceptually know:

- missing: compact storage, desk lamp, side table,
- style: warm wood, matte black, compact,
- constraints: fits compact car, zero/light work preferred,
- saturation: desk already acquired,
- state: active.

That means a new listing is not just “a nice table.” It is potentially “the missing side table that completes the office.”

### 22.3 Ideal-listing retrieval probes

Hoardr can translate a project or standing want into hypothetical ideal listing descriptions and use those for semantic candidate recall.

Example:

> “Compact solid wood side table, warm walnut or oak, clean modern silhouette, good condition, no repair needed, fits in a small car.”

These generated retrieval probes help turn vague user intent into concrete searchable representations. They should improve recall, not act as final truth. Final ranking still needs deterministic constraints and LLM reasoning.

### 22.4 Marginal utility, not absolute quality

A good object is not always a useful object. Matching should estimate the additional value created given what the user already has.

Examples:

- first desk lamp: high utility,
- fourth desk lamp: low utility unless exceptional,
- first crib: high utility,
- second crib: usually low utility,
- crib mattress after crib: high complementary utility,
- chairs after table: high bundle utility,
- replacement part after a broken item: extremely high utility.

This is why Active Projects, saturation, and the user's Hoard/inventory matter. Hoardr should optimize improvement to the user's current life state, not similarity to past clicks.

### 22.5 Bundle-aware search

Most marketplaces rank items one at a time. Hoardr can rank pickup opportunities.

Three small objects may each be moderate matches individually, but together they can be exceptional if:

- they are close to each other,
- they fit one vehicle trip,
- their pickup windows overlap,
- they complete a project,
- they create one coherent room or setup.

The dream output is not merely “here are three listings.” It is:

> “These three free pieces are within two miles of each other, fit your car, and would finish most of your office in one Saturday trip.”

That requires combinatorial reasoning over listings, geography, project state, and logistics. The deterministic system should calculate feasibility; the LLM can explain why the bundle is compelling.

### 22.6 Delta-aware personalized search

Users often do not want to “search” in the classic sense. They want to know:

> “What changed since I last looked?”

Hoardr should understand:

- what is newly posted,
- what the user has already seen,
- what they passed on,
- what newly fits an Active Project,
- what has become urgent,
- what was upgraded by better metadata or escalation,
- what is newly relevant because the user corrected the profile.

The personalized feed is therefore not just a ranked inventory snapshot. It is a stream of meaningful changes in listing-user fit.

### 22.7 Browsing delight vs pickup utility

Some objects are fun to see but not worth hauling home. The system should separate:

- **interesting to see**,
- **worth bending over for**.

A user may enjoy traffic lights, strange machines, and oversized sculptures in the feed while only wanting practical items in alerts. Treating every click as acquisition intent would corrupt the simulation.

### 22.8 Personalized results as a portfolio

The final result set should not be a monoculture of the highest-scoring items. It should be a balanced portfolio:

- **Sure things** — strong taste/project fit, low friction.
- **Project accelerators** — missing pieces that move an Active Project forward.
- **Deal shocks** — exceptional value or rarity, sometimes outside normal patterns.
- **Nearby quick grabs** — low-friction opportunistic finds.
- **Wildcards** — controlled exploration and serendipity.
- **Recipient candidates** — possible gifts or proxy pickups when relevant.

This preserves the emotional pleasure of the feed and prevents early behavior from hardening into a narrow filter bubble.

---

## 23. Unknowns as First-Class UX

Showing unknowns may be one of the most trust-building parts of the product.

Most personalization systems hide uncertainty and act as if they know the user. Hoardr can do the opposite:

> “Here is what I know, what I am guessing, and what I do not know. You can correct me or fill gaps if you want.”

This is especially important because the alternative — asking demographic questions upfront — is rude and often unnecessary.

### 23.1 Unknowns should be framed as utility gaps, not personal questions

Bad framing:

- “Do you have kids?”
- “Are you moving?”
- “Do you have a small apartment?”
- “Do you own a pet?”
- “Are you shopping for a baby?”

Better framing:

- “Are kid-related finds ever useful for you or someone you pick for?”
- “Are compact or small-space finds usually important to you?”
- “Do you want Hoardr to prioritize items that need little or no work?”
- “Are pet-related finds relevant to your household or someone you pick for?”
- “Is your home-office project still active?”

The difference matters. The first version asks for identity. The second asks what kinds of objects are useful.

### 23.2 Gap-fill actions should be lightweight and optional

A good unknown card might offer responses like:

- **Often useful**
- **Sometimes useful**
- **For someone else**
- **Not relevant**
- **Prefer not to say**
- **Not now**

Rules:

1. Never block usage.
2. Never ask a stack of questions like onboarding interrogation.
3. Ask at most one contextual gap at a time.
4. Make dismissal sticky enough not to nag.
5. Treat “prefer not to say” as a valid answer.
6. Do not punish users for leaving an unknown unknown.
7. Let the user answer in natural language if they prefer.

### 23.3 Unknown states are richer than true/false

A gap can be:

- **unknown** — no meaningful evidence either way,
- **weakly inferred** — some evidence, low confidence,
- **conflicting** — evidence points in multiple directions,
- **outdated** — previously true but possibly stale,
- **user-declined** — user chose not to answer,
- **not applicable right now** — no active project or context.

These states should influence whether Hoardr asks, stays quiet, or simply avoids assumptions.

### 23.4 Examples

| Gap | Bad UX | Better UX |
|---|---|---|
| Child-related utility | “Do you have kids?” | “Are kid-related finds ever useful for you or someone you pick for?” |
| Moving | “Are you moving?” | “Is ‘moving in’ an active project right now?” |
| Small home | “Is your apartment small?” | “Should compact or small-space finds be prioritized?” |
| Pets | “Do you have a dog?” | “Are pet-related finds relevant to you or someone you pick for?” |
| Repair tolerance | “Are you handy?” | “Should Hoardr show repair projects, mostly turnkey finds, or both?” |
| Recipient context | “Who are you buying for?” | “Should Hoardr treat this as for you or for someone else?” |

### 23.5 Unknowns improve the LLM context too

Unknowns are not just UI. They are important model context.

If the LLM only receives positive statements, it may fill gaps with confident nonsense. If it receives explicit unknowns, it can reason more honestly:

- “Child-compatible utility is unknown; do not assume either direction.”
- “Repair tolerance is weakly inferred as low; do not hard-filter repairable high-value items.”
- “Recipient context is unclear; explain the item neutrally rather than assuming personal use.”

This makes the transparent portrait useful both to the user and to the agent.

---

## 24. Client-Side Feature & UX Translation

This brainstorm can translate into concrete client-side surfaces without requiring a heavy settings maze.

### 24.1 “What Hoardr Knows” surface

A lightweight surface inside the profile/settings area or accessible from Hoardr chat:

> **What Hoardr currently understands**

Possible sections:

1. **Active now** — Active Projects currently influencing matching.
2. **Taste** — stable aesthetic/craft/material patterns.
3. **Friction** — what the user tends to avoid or tolerate.
4. **Recipient contexts** — gift/proxy picking patterns.
5. **Unknowns & gaps** — things Hoardr does not know.
6. **Not used** — evidence or inferences the user has disabled.

Each statement should show a gentle confidence/source qualifier:

- **Explicit** — user said or configured this.
- **Observed** — learned from repeated behavior.
- **Weak signal** — uncertain hypothesis.
- **Unknown** — no reliable evidence.
- **Outdated?** — may no longer apply.

Avoid showing raw probabilities. Human language is better:

- “seems important”
- “possibly”
- “not sure”
- “you told Hoardr”
- “learned from recent activity”

Each statement should have quick actions:

- **Correct**
- **Outdated**
- **For someone else**
- **Do not use this**
- **Forget**
- **Still true**

### 24.2 Feed card personalization layer

Feed cards should make personalization legible without becoming noisy.

Examples of lightweight explanations:

- “Fits your Home office project”
- “Solid wood · zero work”
- “Close enough for a quick pickup”
- “High-quality outlier outside your usual pattern”
- “Potentially gift-relevant”
- “Shown as a wildcard”

A details page can expand into “Why this?”:

- taste fit,
- project fit,
- friction fit,
- urgency,
- uncertainty,
- what would make it a better match.

Equally useful is “Why not usually shown?”:

- “Too large for your vehicle”
- “More work than you usually prefer”
- “You already have similar items”
- “Low confidence this is relevant”

This turns personalization into a conversation rather than a black box.

### 24.3 Card-level correction menu

Every card can teach Hoardr, but the actions must be fast and non-judgmental.

Possible actions:

- **More like this**
- **Less like this**
- **Not for me**
- **For someone else**
- **Already have one**
- **Too much work**
- **Too bulky**
- **Not my style**
- **Stop showing similar**
- **I still like seeing these**

The important design point is that these are object-centric. They do not ask the user to disclose identity.

“For someone else” should be especially lightweight. It can create or attach to a recipient context without forcing a full workflow.

### 24.4 Active Project detail UX

An Active Project should feel like a living picker brief.

Possible elements:

- lifecycle state: **Active**, **Paused/Off**, **Completed**,
- missing pieces or subgoals,
- items already acquired toward the project,
- current style/friction constraints,
- a visible list of what is currently influencing matching,
- quick controls: pause, resume, complete, edit, clear stale intent.

When a project is completed, Hoardr should stop treating it as unmet desire but remember it for saturation:

- do not keep showing equivalent items,
- do show complementary or replacement items when relevant,
- use the completed project as evidence of taste and owned objects.

### 24.5 Gap-fill cards

Occasionally, Hoardr can surface a single small gap-fill card in the feed, project page, or chat.

Example:

> **Hoardr is not sure:** are compact or small-space finds usually important to you?

Actions:

- Often
- Sometimes
- Only for certain projects
- Not really
- Prefer not to say

Another example:

> **Hoardr is not sure:** are kid-related finds useful for you or someone you pick for?

Actions:

- Often useful
- Sometimes
- For someone else
- Not relevant
- Prefer not to say

The card should feel optional and useful, not like a survey.

### 24.6 Hoardr chat correction flow

The chat interface is the natural place for nuanced correction.

Example:

**Hoardr:** “I’ve been treating compact furniture as important because you often save smaller pieces.”

**User:** “That is because of my car, not my apartment.”

The system should interpret this as a constraint correction, not a style correction. It can then update the simulation conceptually:

- compact size remains important for transport,
- small-space inference is removed or weakened,
- future explanations should not claim the user's home is small.

Another example:

**User:** “Those toys were for my niece.”

The system should:

- reduce personal child-item utility,
- preserve recipient/proxy child-gift utility,
- avoid language implying parenthood,
- optionally ask whether the user wants a lightweight “For my niece” recipient context.

### 24.7 Recipient / gift mode

Recipient contexts should be lightweight, not full user profiles.

Possible UX:

- “For someone else”
- “Gift”
- named temporary context: “For Maya,” “For my niece,” “For classroom”
- optional constraints: age range, interests, quality bar, timing, giftable condition

The key matching effect is separation:

- personal taste remains clean,
- recipient behavior updates the recipient context,
- gift searches can have different quality and presentation standards.

### 24.8 Personalized search modes

The client does not need one universal search box. It can support several modes:

1. **Explicit search** — user types what they know they want.
2. **For you today** — zero-query personalized scan.
3. **Project search** — fill missing pieces for an Active Project.
4. **Conversational search** — relational requests in Hoardr chat.
5. **Gift/proxy search** — recipient-context matching.
6. **Nearby now** — map/radar opportunistic search.
7. **Wildcard serendipity** — high-surprise controlled exploration.

These modes can share the same underlying portrait but weight fit dimensions differently.

### 24.9 Portfolio shelves as visible search output

Instead of one undifferentiated ranked feed, the client can show shelves or sections shaped by the portfolio concept:

- **Best fits today**
- **For your Home office project**
- **Big value finds**
- **Quick grabs nearby**
- **Worth a look outside your usual taste**
- **Possible gifts**

Not every shelf needs to appear every day. Shelves should appear only when enough strong candidates exist.

### 24.10 Notification explanation

Notifications should explain why they are interrupting:

- “Pushed because it fits your active project and may go quickly.”
- “Pushed because it is a rare high-craft match close to you.”
- “In the quiet feed because it is interesting but not urgent.”

This makes the attention boundary legible and gives users control:

- “Notify me for matches like this”
- “Keep these in the feed”
- “Do not interrupt me for this kind of item”

### 24.11 Privacy and control surface

The client should make control feel normal, not hidden behind compliance language.

Useful controls:

- inspect what Hoardr thinks,
- correct inaccurate statements,
- mark statements outdated,
- disable use of a specific inference,
- forget a piece of evidence,
- pause personalization for a project or recipient context,
- clear a temporary context,
- review unknowns and leave them unknown.

The emotional goal is:

> “Hoardr is working with me, not profiling me.”

### 24.12 Feature matrix

| Product function | Client UX | What Hoardr learns | Matching effect |
|---|---|---|---|
| Inspect simulation | “What Hoardr knows” surface | User engagement with transparency | Trust and correction rate |
| Correct statement | Natural-language or quick action | High-quality explicit correction | Overrides weak inference |
| Fill unknown | Optional gap card | Direct utility preference | Reduces uncertainty |
| Mark “for someone else” | Card action or recipient sheet | Recipient/proxy context | Prevents personal profile corruption |
| Complete project | Active Project lifecycle control | Saturation + project end | Stops redundant desire |
| Pause project | Active Project lifecycle control | Temporary suppression | Reduces noise without deletion |
| More/less like this | Feed card action | Taste/friction evidence | Immediate ranking adjustment |
| Why this? | Card/detail explanation | User sees reasoning | Enables correction |
| Why not this? | Hidden-match explanation | Boundary transparency | Teaches system limits |
| Notification control | Push/feed/quiet choice | Attention tolerance | Better interruption discipline |
| Gift context | Lightweight recipient profile | Recipient-specific utility | Better gift/proxy matching |
| Wildcard feedback | “Interesting but not for pickup” | Browsing delight vs utility | Preserves serendipity without corrupting alerts |

---

## 25. Plain-English UI Walkthrough

In plain English, the app should feel mostly the same as it does today — a feed of interesting free stuff — but with a quiet sense that Hoardr is paying attention and can explain itself.

It should **not** feel like a settings-heavy personalization dashboard or a quiz.

### 25.1 The Finds feed looks normal, but cards have a small “why” line

A card might look like:

> **Solid oak side table**  
> Free · 1.2 mi · porch pickup  
> *Worth a look: solid wood, zero work, fits your Home office project*

Or:

> **Vintage traffic light**  
> Free · 3.8 mi  
> *Wildcard: unusual, but you often enjoy sculptural industrial pieces*

Or:

> **Baby stroller**  
> Free · 0.9 mi  
> *High-quality find — possibly useful for you or someone you pick for*

The key is that the explanation sounds like a helpful picker, not like surveillance.

Good phrasing:

- “You usually prefer zero-work pieces”
- “This fits your Home office project”
- “This is outside your usual pattern, but it is an exceptional find”

Bad phrasing:

- “Because you have children”
- “Because you live in a small apartment”
- “Because you are moving”
- “Because you are a parent”

### 25.2 The user can tap “Why this?”

On the listing detail page, there might be a small link or chip:

> **Why is Hoardr showing me this?**

Tapping it opens a simple bottom sheet:

> **Why this?**
>
> - Solid wood, which you often save  
> - Zero work, which you usually prefer  
> - Fits your active **Home office** project  
> - Small enough for your car  
>
> **Not sure about**
>
> - Whether this is for you or someone else

Then simple actions:

- **Looks right**
- **Not for me**
- **For someone else**
- **Too much work**
- **Not my style**
- **Already have one**

That is the main correction loop. No long form. No interview.

### 25.3 Long-pressing or swiping a card gives quick teaching actions

The user does not need to open a settings page. They can teach Hoardr while browsing.

For example:

- **More like this**
- **Less like this**
- **Not for me**
- **For someone else**
- **Already have one**
- **Too bulky**
- **Too much work**
- **Not my style**

If they tap **For someone else**, the app does not ask “Who is this person?” in a nosey way. It might show:

> Should Hoardr remember this as something you pick for someone else?

Options:

- **Just this once**
- **Yes, gift/proxy finds**
- **For my niece**
- **Not sure**

The user can keep it vague.

### 25.4 Occasionally, Hoardr shows one small “gap” card

Not a survey. Not onboarding. Just one small optional card.

Example:

> **Hoardr is not sure**  
> Are compact or small-space finds usually important to you?
>
> [Often] [Sometimes] [Only for certain projects] [Not really] [Prefer not to say]

Another example:

> **Hoardr is not sure**  
> Are kid-related finds ever useful for you or someone you pick for?
>
> [Often useful] [Sometimes] [For someone else] [Not relevant] [Prefer not to say]

This is very different from asking:

> “Do you have kids?”

The user is not being asked to reveal personal facts. They are being asked what kinds of finds are useful.

If they ignore the card, nothing bad happens. If they answer, Hoardr becomes better.

### 25.5 Active Projects become the clearest way to express intent

A project page might look like:

> **Home office**  
> Status: Active  
>
> Hoardr is looking for:
> - compact desk lamp
> - small storage
> - side table
>
> Already found:
> - desk
>
> Current preferences:
> - warm wood / matte black
> - zero or light work
> - fits your car

At the bottom:

- **Pause project**
- **Mark complete**
- **Edit project**

If the user marks it complete, Hoardr stops showing random office furniture but may still show a perfect replacement lamp or complementary piece.

This is important because the user can control the “life situation” layer without ever being asked personal questions.

### 25.6 There is a simple “What Hoardr Knows” page

This could live in settings, profile, or inside Hoardr chat.

It should not feel like a data warehouse. It should feel like a short note from the picker.

Something like:

> ## What Hoardr currently understands
>
> ### Active now
> - **Home office** — active project  
> - **Moving in** — paused
>
> ### Your taste
> - You seem to prefer solid wood and high-craft pieces.  
> - You often like matte black, industrial, or sculptural objects.  
> - You usually avoid flatpack furniture.
>
> ### Friction
> - You usually prefer zero-work or light-prep items.  
> - You often avoid very bulky items.  
> - You seem to prefer washable or easy-to-clean things.
>
> ### For other people
> - You sometimes pick child-related items for someone else.
>
> ### Hoardr is not sure about
> - Whether compact size matters because of your home, your car, or both  
> - Whether you like browsing repair projects even if you rarely pick them up  
> - Whether pet-related finds are relevant
>
> ### Not used
> - “Likes glossy IKEA furniture” — disabled by you

Each item has a small action:

- **Correct**
- **Outdated**
- **For someone else**
- **Don’t use this**
- **Forget**

The tone should be humble: “seems,” “usually,” “not sure.”

No fake precision like “83% likely.”

### 25.7 Hoardr chat can correct the profile naturally

This is where the system becomes really powerful.

Example:

> **Hoardr:** I’ve been treating compact furniture as important because you often save smaller pieces.

User replies:

> That’s because of my car, not my apartment.

Hoardr should understand the distinction:

- compact size still matters for transportation,
- but it should not assume the user has a small apartment.

Another example:

> Those toys were for my niece.

Hoardr should respond something like:

> Got it — I won’t treat those as personal taste. I’ll remember them as something you may pick for someone else.

The user does not need to know anything about the underlying model. They just correct the picker like they would correct a human.

### 25.8 Notifications explain why they interrupted

A push notification might say:

> **Possible Home office match nearby**  
> Compact solid-wood lamp, zero work, 0.8 mi. Pushed because it fits your active project and may go quickly.

Or:

> **Unusual find you may like**  
> Vintage industrial piece nearby. Kept this quiet because it’s interesting but not urgent.

Then the user can tune attention:

- **Notify me for matches like this**
- **Keep these in the feed**
- **Don’t interrupt me for this kind of item**

This makes the difference between “interesting” and “worth interrupting me” visible.

### 25.9 What this feels like over time

At first, the feed is mostly neutral.

After a few days or weeks, it starts feeling subtly more personal:

- fewer obviously irrelevant items,
- more things that fit active projects,
- better explanations,
- occasional controlled surprises,
- less noise after a project is completed.

But the user always has a way to say:

- “No, that’s wrong”
- “That was temporary”
- “That was for someone else”
- “Stop using that”
- “I still like seeing these even if I won’t pick them up”

### 25.10 Two concrete examples

#### Child-related items

A user saves a toy kitchen and taps **For someone else**.

Later, Hoardr does **not** think:

> “This user has kids.”

It thinks:

> “This user sometimes picks child-related items for someone else.”

So the feed does not suddenly become a baby-products feed. But if a very high-quality toy or stroller appears, Hoardr may show it with:

> *Potentially useful as a gift or proxy pickup*

That is the nuance.

#### Completing a nursery project

The user has an Active Project called **Nursery**.

They claim a crib.

Afterward, Hoardr should stop pushing every other crib. But it may start emphasizing:

- crib mattress,
- washable sheets,
- changing table,
- rocking chair,
- storage.

Once the user marks the project complete, nursery items stop being a major theme unless something exceptional appears.

### 25.11 The simplest UX description

The user should feel like:

> “Hoardr is a picker who pays attention, explains their reasoning, admits what they do not know, and accepts correction without making things weird.”

Not:

> “This app is secretly building a profile of me.”

The best version is quiet, humble, and useful:

- no intrusive quiz,
- no creepy labels,
- no heavy personalization dashboard,
- just small explanations, lightweight corrections, optional gap filling, and visible project control.

---

## 26. High-Leverage Relevance Forks — The Garden Question

Some categories are **binary utility forks**: entire classes of supply that are treasure for one user and literal trash for another, depending on a single fact. The canonical example is outdoor space — a bag of soil, a Japanese maple, a pallet of pavers, or a patio set is either a fantastic find or a disposal burden the user would never touch.

A small number of these forks probably explains more matching variance than hundreds of subtle aesthetic tag weights. The ROI per question is enormous compared to gradual taste learning.

### 26.1 Candidate fork list

| Fork question | Treasure if yes | Trash if no | Sensitivity |
|---|---|---|---|
| Outdoor/garden space relevant? | plants, soil, rocks, pavers, trees, patio sets, garden tools | pure disposal burden | **Benign** — safe to ask fairly directly |
| Large-vehicle access? | truck-required furniture, lumber, appliances | physically impossible | Benign logistics |
| Repair/project appetite? | broken high-craft items, parts harvest, project pieces | e-waste clutter | Benign |
| Kid-related finds useful? | toys, strollers, cribs, clothes | irrelevant noise | **Medium** — must stay utility-framed |
| Pet-related finds useful? | crates, tanks, pet gear | irrelevant noise | Medium-low |
| Workshop/maker orientation? | lumber offcuts, materials, tools | bulky junk | Benign |

Note the rudeness scale: garden, vehicle, and repair appetite are **benign logistics** — the product can ask them fairly directly. Kid/pet questions are medium and must stay strictly utility-framed (“useful to you or someone you pick for?”). Health, pregnancy, income, and relationship forks are never acceptable to ask.

### 26.2 The in-feed contextual question beats the onboarding quiz

The strongest form of the garden question is not in a post-onboarding questionnaire — it is a small line **directly beneath a garden listing already in the feed**:

> *(below a “Free — 3 bags of garden soil + pavers” card)*
>
> **Garden & outdoor finds — relevant to you?**  
> [Yes, show them] [Not for me] [Not now]

This form wins for four reasons:

1. **It is contextual.** The user instantly understands why they are being asked — the soil listing right above is living proof of what the category means. No abstraction needed.
2. **It is about listings, not their life.** “Want to see garden & outdoor finds?” is not “Do you have a garden?” Maybe they have a balcony, maybe they garden at a relative's place, maybe they just enjoy browsing. The user never has to disclose their living situation — only whether this *category of stuff* is useful.
3. **The answer does double duty.** It is feedback on that listing *and* a fork resolution for the entire category in one tap, with immediate visible effect.
4. **Zero upfront cost.** No onboarding quiz before the app has proven value. The forks resolve themselves naturally within the first few sessions.

### 26.3 Trigger discipline

Fork questions are expensive attention. Rules:

- **Fire on a high-quality exemplar, not junk.** Ask the garden question when the first clean, high-`dealShock` or clearly desirable garden item hits the user's feed — never on a trash pile. The question borrows the listing's appeal.
- **Once per fork, ever.** Answered, declined, or dismissed — do not re-ask. Dismissal is sticky.
- **One fork at a time.** Never stack multiple fork questions in one session.
- **Reversible in “What Hoardr Knows.”** A fork answer is a user-level statement the user can always flip later.
- **Benign forks first.** Garden/vehicle/repair are safe early questions; medium-sensitivity forks (kids, pets) should prefer passive behavioral evidence first and only ask when the value of knowing is high.

### 26.4 Suppression strength depends on fork type

- **Physical impossibility forks** (no outdoor space → 500 lb of river rock; no large vehicle → a piano): hard suppression is legitimate. The item is literally unusable.
- **Relevance forks** (kids, pets, maker): soft suppression by default — exceptional `dealShock` or gift-relevant items may still transcend the category, and recipient/proxy context can re-open them.

### 26.5 The houseplant trap — supply metadata precision

A user with no garden may still be a plant parent. “No to garden” must kill **outdoor-specific supply** (soil, pavers, trees, lawn equipment, landscaping rock, patio furniture) while preserving **indoor houseplants**.

This is a supply-side metadata requirement: the desire pipeline's `patio_garden` room context is too blunt as-is and needs an outdoor-vs-indoor distinction (e.g. `outdoor_landscaping` vs `houseplant` at item-type or desire level) before the garden fork can operate safely. Blunt forks create exactly the kind of over-filtering this whole document warns against.

### 26.6 Relationship to post-onboarding questions

If onboarding ever includes questions, cap them at **3–5 high-value forks maximum**, framed as listing preferences rather than personal facts — e.g. visual tiles: *“Which of these are ever useful to you?”* (garden plants & outdoor · project/repair items · kid gear · pet gear · truck-sized furniture) — always skippable, never blocking.

However, the in-feed contextual version cannibalizes most of that value with none of the upfront cost. The likely correct answer is that onboarding needs **zero questions** — the fork system resolves cold start naturally within the first sessions, at the exact moment each question becomes concrete.

---

## 27. Lessons from the X/Twitter Open-Source Algorithm

*Source: [`xai-org/x-algorithm`](https://github.com/xai-org/x-algorithm) — the production For You feed code, reviewed 2026-12-10. X operates at hundreds-of-millions-of-items scale with an engagement-maximization objective, so much of the machinery does not apply — but several design decisions are instructive, and a few are sharp warnings.*

### 27.1 Lessons that validate this document's direction

**1. Multi-action prediction, not one relevance score.** X never predicts "relevance." Phoenix predicts separate probabilities for ~20 actions (like, reply, share, dwell, photo expand, *not interested, mute, block, report*) and combines them with explicit weights in a separate, inspectable step. This validates the fit-dimensions architecture: Hoardr should predict P(open details), P(save), P(claim), P(completed pickup), P(pass-for-reason-X), P(not interested) separately rather than collapsing into one desire score. Judgment and combination policy stay decoupled.

**2. Negative signals dwarf positive ones — deliberately.** X's production weights: favorite +0.7, share +2.1 — but *not interested −55.7, mute −58.8, report −234*. One explicit negative outweighs dozens of passive positives. A user's "not for me" / "never show this" is the highest-information signal they ever give and should hit hard. X's calibration subtlety also matters: weights multiply *predicted probabilities*, not raw counts — rare actions need large weights because baseline propensity is tiny. Same reason a completed pickup (rare, high-information) should massively outweigh a scroll-past (common, noisy) in the taste ledger.

**3. The user is their action history, not a profile embedding.** Phoenix retrieval carries **no learned per-user ID embedding** — the user is represented purely by the sequence of things they interacted with, plus a few coarse features. Strong independent validation of the evidence-atom / taste-ledger model: the portable, inspectable action history *is* the user model, even at X's scale.

**4. Visibility and ranking are separate systems.** X: ranking decides order; visibility filtering decides showability — different services, different inputs, different rules. This is precisely Hoardr's judge/match engine separation. X adds a nuance worth stealing: **stricter rules for out-of-network content** — the same spammy post is dropped for strangers but allowed for followers. Hoardr analog: external scraped listings face stricter integrity/uncertainty treatment than first-party verified posts when surfacing to users with no trust relationship to the source.

**5. Seen suppression is non-negotiable.** X runs *four separate filters* for already-seen/already-served posts. Re-showing evaluated inventory is pure noise — validates the delta-aware feed.

### 27.2 New lessons worth stealing

**6. New-author boost — the supply-side cold start.** X lifts posts from low-impression authors toward a target position. Hoardr has the same problem on the *giver* side: a first-time giver's listing can die unseen, and then they never post again. A **new-giver boost** — guaranteed initial visibility for first-party or first-time givers — is a growth loop, not just fairness.

**7. Diversity is deliberate post-processing, not an emergent property.** X applies author-diversity decay and reorders the final feed with DPP (determinantal point process — a diversity-promoting selection algorithm). Hoardr analog: category/room/aesthetic diversification so the feed is never five chairs in a row. Rank for quality first, then reshape for variety as a separate pass.

**8. Candidate isolation for cacheability.** X's transformer scores each candidate *independently* — candidates cannot attend to each other — so scores are stable and cacheable regardless of batch composition. For Hoardr's LLM reranker this suggests a two-pass split: per-listing scoring against the user portrait (independent, cacheable, delta-computable as new listings arrive) *then* a separate relational pass for bundles/pairing/contrast (inherently cross-item, run on demand). Per-item scores should not depend on what else happens to be in inventory that day.

**9. Instant representability of new items.** X uses hash-based embeddings so new posts are representable immediately — no vocabulary, no retraining. Hoardr already gets this right: new listings are matchable the moment the desire pipeline writes metadata. The lesson is to *protect* that property — never let matching depend on per-listing accumulated interaction data, because most listings die in hours.

**10. Negative feedback stays user-local.** X notes mass-report brigading cannot tank a post globally because ranking is personalized prediction — brigaders mostly affect users similar to themselves. For Hoardr: one user's pass must never lower a listing's global quality or visibility for others. Feedback is user-local evidence, full stop — which also matters for reseller/bot defense, since coordinated actors should not distort what other users see.

**11. Freshness decay is steep.** X hard-drops posts older than 48 hours. Free stuff perishes even faster — curb alerts die in hours. Temporal decay belongs deep in the scoring function, not as a cosmetic "new" badge.

### 27.3 The critical anti-lesson — where X is a warning, not a model

**X optimizes time-on-site. Hoardr must optimize time saved.** X's loss surface — dwell, dwell time, "read all the way through," video continuation — pulls toward *entertainment*. If Hoardr copies that naively, the feed fills with traffic lights and taxidermy because they are fun to look at, while practical items users would actually pick up get buried.

This is exactly why the **browsing delight vs pickup utility** separation is load-bearing: X's core failure mode is conflating them. Hoardr's north star is the opposite of dwell — *"94 scanned · 3 worth your time"* means the user opens the app less, not more. Dwell is acceptable as a weak interest signal but must never become the optimization target. The terminal metric is **completed pickups per unit of user attention**, not attention itself.

### 27.4 What does not transfer

- **Two-tower retrieval / neural candidate generation** — X needs it for hundreds of millions of posts; Hoardr's entire metro inventory fits in one LLM context window, so the LLM-reranker-over-compact-cards design remains correct.
- **Engagement-weight tuning as the main product lever** — X tunes weights to maximize session time; Hoardr tunes for pickup conversion and noise reduction. Same machinery shape, opposite objective.

---

## 28. Open Product Questions

1. **What exactly are the Active Project lifecycle states?**
   - Minimum candidate: active / paused-or-off / completed.
   - Should “expired” or “stale” be explicit, or derived automatically?

2. **How visible should the simulation be?**
   - Full profile page?
   - Chat-only inspection?
   - Small “Why this?” layer plus corrections?

3. **What is the right language for recipient context?**
   - “For someone else”
   - “Gift”
   - “For my household”
   - “For a project”
   - “Not for me”

4. **Should browsing delight and pickup utility be separate scores?**
   - Some users love looking at weird objects they would never haul home.
   - Serendipity may depend on preserving that distinction.

5. **When should Hoardr ask a clarifying question?**
   - Only when evidence conflicts?
   - Only when the answer affects hard filtering?
   - Only inside conversation, never as onboarding interrogation?

6. **How much of the simulation should be shared with buyer-side targeting?**
   - Strong privacy boundary needed.
   - Contextual utility segments may be acceptable; inferred identity segments should not be.

---

## 29. Recommended Direction

The strongest direction is:

1. **Use Active Projects as the primary explicit situation layer.**
2. **Pin down lifecycle states so projects can become inactive, complete, or off.**
3. **Learn stable taste and constraints from behavior, but interpret negative evidence cautiously.**
4. **Model recipient/proxy utility separately from personal utility.**
5. **Treat life context as probabilistic hypotheses, never identity labels.**
6. **Use quality-adjusted evidence so bad listings do not teach the wrong lesson.**
7. **Preserve controlled exploration so the feed remains serendipitous.**
8. **Make the simulation transparent and correctable in natural language.**
9. **Expose unknowns as first-class UX and let users fill gaps voluntarily.**
10. **Let Hoardr use the simulation quietly in conversation rather than reciting demographic assumptions.**
11. **Use deterministic retrieval and constraints first, then LLM reasoning over compact candidate sets.**
12. **Rank marginal utility, project progress, and pickup bundles rather than isolated item similarity.**
13. **Return personalized results as a portfolio: sure things, project accelerators, deal shocks, quick grabs, wildcards, and recipient candidates.**

The simplest north-star phrasing:

> Hoardr should learn what is worth bending over for — for you, right now, in your real life — without needing to know exactly who you are.
