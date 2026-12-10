# Finds feed — the ideal filtering UX

**Updated 2026-12-09 · UX exploration, not a spec.** What should filtering *feel* like? This doc explores the ideal before the mechanics — grounded in `docs/TASTE_MATCH_ENGINE.md`'s authority split (judge measures facts, taste engine decides per user) and `docs/JEV_QUESTION_AUDIT.md`'s honesty posture.

---

## 1. The dream: a picker, not a catalog

The feed shouldn't feel like a marketplace you sift — it should feel like **a person who already sifted, and who knows you**. "94 scanned · 3 worth your time" is the promise; filtering is how the user shapes what "worth your time" means *for them*.

So a filter is not a settings panel. It's **the user talking to the picker**, in human words:

- *"only stuff that works"*
- *"nothing I have to fix"*
- *"safe for the baby"*
- *"show me the gambles"* ← just as valid as *"only the sure things"*
- *"things for my living room"*
- *"just posted, before the crowd"*

## 2. The key insight: personas, not strictness

A single quality dial assumes everyone wants the same direction at different intensity. Real users differ in **what** they're picky about:

- **The Fixer** tolerates effort and risk (`functional_repair`, `not_specified`) because broken-and-cheap is arbitrage — but demands the raw material be worth it.
- **The Curator** tolerates nothing: near-new, zero work, fully verified.
- **The Parent** demands safe + washable + stated-working.
- **The Curb Runner** optimizes for *first there* — freshness and curb handoff over everything.

Nobody is "less picky" — they're picky along different axes. A persona is a **named bundle of facet tolerances**: pick "Fixer" and every uncertainty floor moves at once, in that persona's direction. Pick "Curator" and the same axes move the opposite way. It's still the same small set of judge-measured facets underneath — the persona is the *human name* for a tolerance vector.

Design consequences:

- **Persona ≠ taste.** Persona answers *"how much work and risk will you accept?"* — never *"what do you like?"* Style/category preference stays in the Taste Ledger; mixing them makes personas feel wrong and poisons the ledger.
- **Presets must be revisable.** Picking a persona presets the facets; tweaking any one should visibly mark "custom," not silently break the preset.
- **A persona can be learned, not just chosen.** Claim patterns already imply it ("you keep grabbing broken electronics — want Fixer mode?").

## 3. What the ideal UX actually looks like

Three layers, each doing a different job:

**Cards carry the evidence.** The feed's intelligence should be *visible without touching anything*: each card quietly shows why it passed — `works`, `like new`, `zero work`, `curb`, `couldn't verify`. Filtering then feels like sharpening a feed you can already read, not poking a black box. This is the single highest-impact change — it makes the picker feel present even at "show me everything."

**Steering is coarse and human-voiced.** One obvious control surface — not a settings page. Today's honest candidates:

- a **persona picker** (Fixer / Curator / Parent / Curb Runner / custom) — the strongest fit for the data, because personas are vectors where a strictness dial is only a line;
- a strictness dial (Chill / Picky / Full Raccoon — shipped v1) as the fallback *within* a persona for "how much today";
- quick toggles for the two or three axes people actually reach for mid-scroll (`it works`, `fits my car`, `just posted`).

**Depth is learned and conversational, not clicked.** Nobody should maintain twelve switches. Passes already teach the profile (`"bad_condition"` tightens the condition floor); chat already accepts *"never show me anything that needs work."* The rich controls set the mood; the long-term preference should accumulate from behavior — the UI's job is to make what was learned *visible and reversible*, not to re-implement it as toggles.

## 4. The honesty contract

Whatever the controls end up being, these stay true:

- **Narrate, don't hide.** The feed says what the filter did (`12 verified keepers at Full Raccoon`); "couldn't verify" is a badge, not a disappearance.
- **Missing data isn't a defect.** Lenient settings hide only flagged items; strict settings may *require* evidence — never punish a listing for a facet the judge never measured.
- **Every filter is a suggestion, not a gate.** The blind spots are where the arbitrage lives — the same flag that scares the Curator *attracts* the Fixer. Three positions everywhere: want / don't care / avoid.

## 5. What we have to work with (high level)

The judge already decomposes every listing into honest facts — condition, stated function, effort before usable, washability, logistics, who's-it-for, named blind spots, freshness/effort scores. Coverage is real but uneven (condition ~86%, effort ~75%, washable ~67%, function ~53% — some facets like environment/handoff are sparse, and `cosmeticEffort` is dead at 0%). Everything lands on the client already; today's filtering is a pure view transform.

**The open frontier** is mostly *intent*, not attributes: "matches what I'm hunting" needs wants/projects joined to the feed, and style ("matches my room") needs draft taste vocabulary that's confident-wrong today. `craftTier` — real quality vs. flatpack — is the single biggest missing fact.

## 6. Open questions

- **Persona vs. dial vs. toggles** — is the persona picker *the* surface, with the dial inside it? Or do personas only live in onboarding/profile while the feed keeps the coarse dial?
- **Custom state** — when a user tweaks a persona's facets, what does the UI say? ("Fixer · tuned"?)
- **Where does persona live** — session mood (device-local, like today's dial) or profile (physics_jsonb, follows the account)? Likely: feed pick = session, "always me" = opt-in write to profile.
- **Ask vs. learn** — how much is declared (onboarding persona pick) vs. derived (claims/passes suggest one)? The eval set already expects persona-divergent behavior.
- **How visible is the evidence** — badges on every card vs. on-demand (tap/long-press)? Density vs. cleanliness is a real brand tension.
