# Claim Decision Framework: Every Reason a Human Claims (or Passes on) a Free Item

**Purpose:** First-principles taxonomy of human decision factors on a free-stuff exchange, plus concrete metadata producers and product/UX ideas to help recipients decide in under 3 seconds.  
**Related:** See [`CRITIC.md`](./CRITIC.md) for the technical review of Hoardr’s JEV implementation and System One → System Two LLM escalation architecture.

---

## Why Free-Stuff Decisions Are Different from Shopping

When price = `$0`, money stops being the primary filter. **Friction, hygiene, space, taste, hidden activation costs, race odds, and disposal regret take over.**

A human staring at a free listing runs a subconscious **6-pillar mental checklist** in under 5 seconds. Below are **24 distinct decision factors** across those 6 pillars, why each makes someone say YES or NO, and which pipeline stage (Deterministic / JEV System One / Vision LLM / System Two / User Profile) should own each one.

---

## Pillar 1: Taste, Craft & Spatial Identity (*"Will this elevate my home or cheapen it?"*)

| # | Decision Factor | Why People Say YES vs. NO | Producer |
|---|---|---|---|
| 1 | **Material Honesty & Aging Curve** | Solid wood, cast iron, brass, full-grain leather, stoneware, stainless steel **age UP** (scratches = patina, refinishable). Particle board, thermofoil, bonded faux leather, chrome-plated plastic **age DOWN** (peeling/swelling = landfill). | JEV Choice (`material`, `craftTier`) + Vision LLM joinery/surface cues |
| 2 | **Design Grammar & Era** | Mid-century, Japandi, minimalist, industrial, Bauhaus, Scandinavian, art deco, antique ornate, boho, farmhouse, utilitarian generic. People carry strong **anti-tastes** (*"never rustic farmhouse"*, *"no glossy black glass"*). | JEV parallel Nouls (with **visual exemplar criteria**) + Vision LLM `vibeTags[]` |
| 3 | **Visual Weight & Scale** | Two sofas of identical length feel totally different: skinny tapered legs / open frame (**airy/visually light**, makes a 550 sq ft apartment breathe) vs boxy skirted dark block (**visually heavy**, suffocates small rooms). | JEV Choice (`silhouette`, `visualWeight`: `airy_light \| balanced \| heavy_anchoring`) |
| 4 | **Color Undertone & Material Finish Harmony / Contrast** | People reject clashing wood undertones (warm orange oak vs cool gray-wash vs dark walnut) and clashing metals (warm brass vs cool chrome vs matte black). Also distinguishes **hero statement piece** vs **quiet neutral staple**. | JEV parallel Nouls (`colorPalette`, `surfaceFinish`, `undertone`: `warm \| cool \| neutral`) + deterministic `dominantHex` |
| 5 | **Brand, Maker & Quiet Pedigree** | Free IKEA Lack ≠ free vintage IKEA Stockholm ≠ free Herman Miller / Room & Board / DWR / Vitamix / All-Clad / Le Creuset / Breville / Patagonia. Pedigree compresses quality, durability, and resale confidence into one word. | Vision LLM `visibleBrandModel` → JEV SDE Verifier Noul → System-2 check on high-value claims |
| 6 | **Relational Fit with Owned Pieces (Harmony vs. Deliberate Contrast)** | People rarely furnish from zero—they own a walnut credenza or navy sofa and want something that *pairs with* or *deliberately contrasts* it, not a clone of the same wood tone. | User `TasteProfile.ownedPieces` + Chat Agent reranker + JEV visual-instruction comparison |

---

## Pillar 2: Practicality, Fit & Compatibility (*"Will it physically work in my life?"*)

| # | Decision Factor | Why People Say YES vs. NO | Producer |
|---|---|---|---|
| 7 | **Vehicle, Doorway & Stairwell Geometry** | A couch can fit in a van and still fail a 28" walk-up stairwell turn. Users need `sizeClass`, `weightClass`, `dimensionsCm`, `stairs`, **AND `disassembles`** (`already_disassembled \| easy_legs_off \| rigid_monolith`). | Regex (`dimensionsCm`, `stairs`) + JEV (`sizeClass`, `weightClass`, `disassembles`, `fragility`) |
| 8 | **Hard Compatibility & Sizing Specs** | A free item in the wrong standard is 100% useless: **bed/mattress size** (`twin/full/queen/king`), **bike frame height**, **clothing/shoe size**, **appliance power** (`120V` vs `240V`, gas vs electric), **tech obsolescence** (2012 iMac, VGA-only monitor, Micro-USB/Lightning vs USB-C). | Vision LLM category-typed `compatibilitySpecs` + deterministic regex |
| 9 | **Renter vs. Homeowner Feasibility** | Renters auto-pass anything requiring hardwiring (chandeliers, wall sconces), plumbing hookups, drilling into tile/masonry, or permanent yard installation. | JEV Choice (`setupAndHiddenCost`: `plug_and_play \| light_assembly \| wall_mount_or_drill \| hardwired_or_plumbed \| needs_part_or_consumable`) |
| 10 | **The "Free Puppy" Trap (Hidden Activation Costs)** | *"Free espresso machine (needs $75 portafilter)"*, *"free printer (no ink = $80)"*, *"free laptop (no charger)"*, *"free crib (missing hardware)"*, *"free lamp (no shade)"*. Discovering a free item really costs $90 + 3 orders kills trust. | Vision LLM `missingPartsOrHiddenCosts[]` + JEV Noul `has_hidden_activation_cost` |
| 11 | **Bundle / "Must Take All" Disposal Burden** | *"Solid oak desk + 3 broken plastic chairs + boxes of junk — must take everything."* Having to haul and pay to dump someone else’s trash to rescue one good item is a dealbreaker for most people. | Regex + JEV Noul (`take_all_required`) + `photo_item_count` + Vision LLM `pileItems[]` |
| 12 | **Space Budget & Multi-Purpose Utility** | City dwellers count every square foot: foldable/stackable/nesting/under-bed/wall-slim items win over single-purpose space hogs (bread maker, foot spa, giant elliptical). | JEV Choice (`silhouette: compact_slim \| modular_stackable`) + Vision LLM `spaceFootprintNote` |

---

## Pillar 3: Hygiene, Safety & Trust (*"Do I feel safe bringing this into my home?"*)

| # | Decision Factor | Why People Say YES vs. NO | Producer |
|---|---|---|---|
| 13 | **Sanitization & Pest / Bedbug Risk** | Non-porous hard surfaces (metal, glass, ceramic, sealed wood) take a 2-minute wipe. Mattresses, pillows, rugs, and porous upholstery—especially left on a sidewalk—trigger instant bedbug/mite/allergen fear. | JEV Score (`cleanability` — preserve full distribution!) × `handoffSetting` (`curb_fcfs` × `porous` = red alert) |
| 14 | **Household Exposure (Pets, Smoke, Mold, Damp)** | Allergy, asthma, and baby households hard-veto smoke, pet dander, and damp/basement storage. Conversely, *"smoke-free, pet-free home"* is one of the highest-converting trust signals in secondhand goods. | Regex + JEV Choice (`environmentExposure`) |
| 15 | **Photo Background & Caretaker Signal** | Humans judge a free sofa in 0.5 seconds by **the room behind it**: a bright, clean living room signals a cared-for object; a wet alley curb, cluttered damp garage, or stained carpet triggers immediate *"ick"*. | Vision LLM (`settingContext`: `clean_indoor \| garage_storage \| outdoor_dry \| curb_exposed \| cluttered_uncertain`) |
| 16 | **Safety, Recalls & Food/Baby Standards** | Expired car seats (unsafe/illegal to reuse), drop-side cribs, deeply scratched non-stick Teflon vs eternal cast iron/stainless steel, frayed-cord vintage lamps, unvented space heaters. | Deterministic rules (category × age/keywords) + Vision LLM safety flag |
| 17 | **Visual Honesty & "Catfish Risk"** | One dark, blurry photo from 15 feet away; stock/catalog photo instead of the real item; item buried in a pile; or photos contradicting the text (*"great condition"* while photo shows a huge tear). | JEV Nouls (`is_stock_photo`, `photos_contradict_text`, `photos_clear_enough_to_inspect`) + photo count/resolution |

---

## Pillar 4: Work, Glow-Up & Value Math (*"Is it worth my Saturday?"*)

| # | Decision Factor | Why People Say YES vs. NO | Producer |
|---|---|---|---|
| 18 | **Reversible Glow-Up vs. Fatal Damage** | A water ring on solid teak, tarnished brass, or loose chair screw is a **20-minute fix** that turns $0 into $400. Swollen MDF, peeling bonded leather, cracked marble, missing proprietary power brick, or a dead compressor is **fatal**. | Vision LLM (`visibleFlaws[]`, `flawReversibility`) + JEV `renovation_effort` Score (with distribution) |
| 19 | **"Worth the Schlep" Ratio (Value ÷ Hassle)** | Nobody drives 30 minutes in city traffic for a $15 Target lamp; almost anyone will for a $600 Vitamix or $900 credenza. Value surprise relative to pickup effort is the core excitement driver. | Vision LLM `roughCompRangeUsd` (JEV-verified) ÷ (`FulfillmentPort` effort + travel distance) |
| 20 | **Exit / Regret Cost ("White Elephant Risk")** | If a free mug disappoints, re-donating it takes 10 seconds. If a free 200lb sleeper sofa, upright piano, or massive entertainment center doesn’t fit or smells bad, **re-disposal costs $150–$400**. High exit cost requires far higher certainty before claiming. | **100% deterministic in code** from `(weightClass, sizeClass, itemType)` + liquidity |
| 21 | **Strict Upgrade vs. Hoard Saturation** | Most users already own a coffee table, toaster, or desk chair. They only want something that is a **strict upgrade** over their current piece, or fills an active life-chapter project (*moving, nursery, hosting, new hobby*)—never duplicates of what they just claimed. | User `TasteProfile` (`ownedPieces`, `projects`, `Hoard saturation` in `taste-ledger.ts`) |

---

## Pillar 5: Race Dynamics, Timing & Social Friction (*"Will it even be there, and is pickup awkward?"*)

| # | Decision Factor | Why People Say YES vs. NO | Producer |
|---|---|---|---|
| 22 | **Curb Race Odds & Freshness Decay** | A `"curb alert"` mid-century dresser posted 4 hours ago in SF Mission is almost certainly **already gone**. A held porch pickup posted 12 minutes ago is high-odds. Users hate showing up to an empty sidewalk. | `handoffSetting` (`curb_fcfs` vs `porch_held_contactless`) + `postAgeHours` + `compValue` scarcity model + live revalidation |
| 23 | **Schedule & Handoff Compatibility** | *"Must be gone by 5pm today"* kills anyone at an office; *"porch pickup anytime this weekend"* is effortless. | Regex + JEV/LLM `pickupWindow` (`urgent_today \| flexible_weekend \| scheduled_appointment \| fcfs_now`) vs `user.pickupSchedule` |
| 24 | **Personal Safety & Social Comfort** | Many users (especially solo pickers) love contactless porch/driveway handoffs and avoid entering a stranger’s apartment (`inside_home_entry`), night pickups, or vague neighborhoods without an exact pin. | JEV Choice (`handoffSetting`) + `contact.map_pin` + `user.allowInsideHomeEntry` |

---

## Pillar 6: Recipient Archetypes & Second-Order Motivations

Not every user is decorating an apartment. Recognizing **which persona mode** a user (or project) is in prevents global vetoes from destroying niche treasure:

- **The Nest-Builder / Upgrader:** Wants turnkey, clean, cohesive taste, strict upgrades, zero DIY.
- **The DIYer / Refinisher / Maker:** Actively *wants* `solid_wood` + `cosmetic_refresh` or `raw_materials` / `salvage`—the judge must **never** globally veto refinishable gems.
- **The Life-Chapter Sprinter:** Moving boxes, baby gear, nursery furniture, starter kitchen, dorm setup—high urgency, checklist bundling, zero tolerance for missing safety/compatibility specs.
- **The Treasure Hunter / Collector / Flipper:** Driven by `Value ÷ Hassle`, brand pedigree, vintage/rare finds, and resale liquidity—willing to drive further or clean up a piece for a $400+ comp surprise.
- **The Practical Minimalist / Eco-Pragmatist:** Cares about durability, repairability, low-waste utility, and quick neighborhood grabs (walk/bike radius).

---

## Product & UX Ideas: Turning Metadata into a "Decide in 3 Seconds" Experience

Metadata hidden in JSONB helps nobody. Here is how to surface these 24 factors so Hoardr feels impossibly sharp compared to Craigslist, Facebook Marketplace, or Buy Nothing:

### 1. The "Bend-Over Receipt" (3-Second Decision Card)
Instead of making users decode 20 raw tags or read a rambling post, render **4 scannable truth lines** on every listing/alert:
- **What & Value:** `Solid walnut side table · Mid-century · ~$180–250 comp`
- **Condition & Work:** `Good (92% sure) · Wipe & go · Minor ring on top (reversible)`
- **Pickup Physics (personalized):** `Fits in your Honda Fit · Solo lift · Porch pickup · 1.4 mi` *(or amber badge: `Needs 2 people — ask a friend`)*
- **Catch / Unknowns:** `Dimensions not listed` · `Pet/smoke status unstated` *(never hide missing facts!)*

### 2. "Questions to Ask Before Driving" (Weaponized Uncertainty)
When JEV + System Two leave a high-stakes field genuinely unresolvable from the listing (no dimensions on a sofa, untested appliance, unclear whether a crib has all bolts, curb-still-there risk), **turn `unknownsToAskGiver[]` directly into the pre-filled outreach message**:
> *"Hi! Interested in the walnut dresser — quick check before I head over: is it still available, roughly how wide is it, and are there stairs to carry it down?"*

This turns JEV’s calibrated uncertainty from a backend metric into a **high-trust, time-saving user feature**.

### 3. Honest "Catch Badges" (High-Trust Anti-Regret Warnings)
Automatically surface only the flags that actually bite:
- **Free Puppy Alert:** *"Missing power cord (~$25 replacement)"*
- **White Elephant Warning:** *"200+ lb item — hard to re-dispose if it doesn’t fit"*
- **Curb Race Risk:** *"Curb alert · posted 2h ago — likely competitive"*
- **Porous + Curb Flag:** *"Upholstered item photographed outdoors"*
- **Must Take All:** *"Giver requires taking the entire pile"*
- **Photo/Text Mismatch:** *"Text says 'like new' but photos show visible wear"*

### 4. "Why For YOU" + Contrast / Upgrade Explanations
Because we hold both the listing’s structured taste/physics AND the user’s `TasteProfile`:
- **Harmony / Contrast callout:** *"Matte-black steel + clean geometric silhouette — sharp modern contrast next to your mid-century walnut credenza."*
- **Upgrade callout:** *"Solid oak replacement for your current particle-board desk."*
- **Project slot fill:** *"Checks off #3 on your Moody Home Office list — 0.8 mi from the lamp you saved (1-trip bundle)."*

### 5. Trip Bundling ("1-Hour Saturday Loop")
With clean `sizeClass`, `dimensionsCm`, `handoffSetting`, `pickupWindow`, and coordinates across a city’s 30–80 active keepers, the agent can proactively propose:
> *"Three keepers in Mission/Bernal all fit in one Honda Fit load this Saturday morning (2.1 mi loop total)."*

### 6. Personalized Probability Thresholds (Not One Global Gate)
Keep JEV’s raw probability distributions so **each user’s strictness controls their own risk boundary**:
- Turnkey neat-freak: `P(zero_work) >= 0.75` AND `P(wipe_or_dishwasher | machine_washable) >= 0.80` AND `P(clean_indoor) >= 0.70`.
- Weekend woodworker: `P(solid_wood) >= 0.75` AND `renovation_effort` up to `cosmetic_refresh` allowed, even if `item_condition` is `rough`.
- High-exit-cost safety ratchet: for any `white_elephant` item (`over_60kg_very_heavy` or `truck_required` + bulky), automatically require higher confidence (`>= 0.85`) and clearer photos before pushing an interruptive alert.

### 7. One-Tap Disambiguated Passes That Actually Teach the Engine
Wire pass reasons straight into the new metadata dimensions:
- *"Not my vibe"* → penalizes `aestheticStyle` / `silhouette` / `surfaceFinish` / `craftTier` (never coarse category).
- *"Too much hassle / won’t fit"* → tightens `physics` (`vehicle`, `carryCrew`, `stairsTolerance`, `radius`).
- *"Too rough / ick"* → tightens `minCleanability` / `maxRenovationEffort` / `settingContext` floor.
- *"Too risky / unclear"* → raises user’s personal confidence threshold.
- *"Already have one"* → increments Hoard saturation without hurting taste.
