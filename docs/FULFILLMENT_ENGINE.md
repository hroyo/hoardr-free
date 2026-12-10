# FULFILLMENT_ENGINE — Logistics, Exchange Options & Local Services

**Status:** Directional strategy & architecture doc. The thin deterministic MVP stub is **landed and consumed** — `packages/core/src/ports/fulfillment.ts` (`createSelfAndGiverFulfillmentPort`, `0d99ad9`) is called by `rankCandidates` for feasibility + effort scoring against `taste_profiles.physics_jsonb`. Third-party couriers, at-home handymen, cleaners, and multi-leg escrow remain post-MVP — they plug in behind `FulfillmentPort` without touching the Taste Ledger.
**Tier:** `docs/` — narrative & design space. Separated deliberately from `docs/TASTE_MATCH_ENGINE.md` so Taste (subjective desire) and Fulfillment (physical execution, scheduling, privacy, pricing, and multi-party services) iterate independently.

---

## 1. Why Fulfillment Is Its Own Engine

Taste and Fulfillment have completely different physics, trust boundaries, and iteration speeds:
- **Supply / Judge Engine** answers: *"What IS this object, is it real/safe, and what are its objective origin & physical facts?"*
- **Taste / Match Engine** answers: *"How much does THIS person WANT this object?"*
- **Fulfillment Engine** answers: *"HOW does this object get from Giver → Recipient's home, clean and working — and at what effort, cost, and safety profile?"*

Keeping Fulfillment behind a thin port (`FulfillmentPort`) means:
1. Listings never hardcode routing or third-party service logic — they record **factual origin & physical conditions only** (including an optional giver delivery offer as a giver-declared fact).
2. The Taste Engine never entangles delivery pricing, courier matching, or exchange negotiation into taste math — it simply asks `FulfillmentPort` for the best feasible plan for this user.
3. MVP ships a ~50-line deterministic implementation (`SelfAndGiverFulfillmentEngine`) in `<1ms` at `$0`, while post-MVP swaps in third-party haulers, at-home handymen, cleaners, and multi-leg escrow with **zero changes to the Judge or Taste Ledger**.

---

## 2. The Contract Boundary: `FulfillmentPort`

Respecting `ARCHITECTURE.md` domain boundaries (`domains/demand` never imports `domains/transactions` internals), `FulfillmentPort` is a clean interface injected at composition time:

```ts
export type FulfillmentRequest = {
  // Factual object & origin conditions (from Supply / Judge Closed Spine — zero PII)
  listingPhysicals: {
    sizeClass?: "hand_carry" | "car_fit" | "truck_required" | "unknown";
    weightClass?: "under_10kg_light" | "10_25kg_medium" | "25_60kg_heavy" | "over_60kg_very_heavy" | "unknown";
    dimensionsCm?: { widthCm?: number; depthCm?: number; heightCm?: number };
    carryCrew?: "one_person" | "two_person" | "crew_or_movers" | "unknown";
    stairs?: "none" | "up" | "down" | "up_and_down" | "elevator_available" | "unknown";
    disassembles?: "already_disassembled" | "yes_easy" | "no_rigid" | "unknown";
    fragility?: "rugged" | "standard" | "fragile_glass_ceramic" | "unknown";
    loadingAccess?: "driveway_or_garage" | "loading_dock_or_elevator" | "street_parking" | "narrow_access" | "unknown";
    handoffSetting?: "curb_fcfs" | "porch_held_contactless" | "driveway_or_garage" | "inside_home_entry" | "public_meetup" | "unknown";
    cleanability?: "hard_to_sanitize" | "spot_or_steam_clean" | "machine_washable" | "wipe_or_dishwasher" | "unknown";
    renovationEffort?: "zero_work" | "light_prep" | "cosmetic_refresh" | "functional_repair" | "heavy_restoration_or_salvage" | "unknown";
    setupAndHiddenCost?: "plug_and_play" | "heavy_assembly" | "wall_mount_or_drill" | "hardwired_or_plumbed" | "needs_part_or_consumable" | "unknown";
    takeAllRequired?: boolean;
    environmentExposure?: "pet_smoke_free_stated" | "unknown" | "pets_present" | "smoke_or_odor" | "outdoor_or_damp_stored";
  };
  giverOffers?: Array<{
    id: string;
    mode: "curb_fcfs" | "porch_held" | "driveway_or_garage" | "inside_home" | "public_meetup" | "giver_delivery";
    feeCents: number; // 0 for free pickup; e.g. 10000 for "$100 delivery"
    stairsOverride?: "none" | "up" | "down" | "elevator_available";
    carryCrewOverride?: "one_person" | "two_person" | "crew_or_movers";
    maxDeliveryKm?: number;
    notes?: string;
  }>;
  origin: { lat?: number; lng?: number; neighborhood?: string };
  distanceMeters?: number | null;
  userPhysics: {
    vehicle?: "walk" | "bike" | "compact_car" | "suv" | "truck";
    carryCrew?: "solo" | "partner" | "helpers";
    stairsTolerance?: "none" | "few_flights" | "any";
    minCleanability?: "wipe_or_dishwasher" | "machine_washable" | "spot_or_steam_clean" | "any";
    maxRenovationEffort?: "zero_work" | "light_prep" | "cosmetic_refresh" | "functional_repair" | "any";
    allowInsideHomeEntry?: boolean;
    maxServiceBuyoutCents?: number; // 0 in Free MVP; post-MVP budget to buy down friction
  };
};

export type FulfillmentLeg = {
  kind:
    | "self_pickup"
    | "giver_delivery"
    | "third_party_haul"
    | "handyman"
    | "cleaning"
    | "repair"
    | "curb_runner"
    | "junk_haul";
  providerActorId?: string; // absent for self_pickup; giverId or third-party providerId
  mode: string;             // e.g. "porch_held", "inside_home", "van_delivery", "in_home_assembly"
  feeCents: number;
  paymentRule: "free" | "pay_at_handoff_warning" | "hoardr_escrow";
};

export type FulfillmentPlan = {
  id: string;
  legs: FulfillmentLeg[];
  feasible: boolean;
  blockers: string[];       // e.g. ["requires_truck", "below_min_cleanability"]
  userEffortScore: number;  // 0 (turnkey delivered) .. 1 (maximally difficult)
  totalFeeCents: number;
  summary: string;          // e.g. "Porch pickup (fits Honda Fit, $0)" or "Giver delivery ($100)"
};

export interface FulfillmentPort {
  estimateBestPlan(req: FulfillmentRequest): FulfillmentPlan;
  listPlans(req: FulfillmentRequest): FulfillmentPlan[];
}
```

### Where `listingPhysicals` Come From (Producer Questions)

The `handoffSetting` / `environmentExposure` facets are fulfillment physics, not taste — the JEV battery questions that produce them are **stated-fact + photo-evidence nouls**, one per option, not a single multi-choice pick (JEV question audit §7: per-option nouls dead-zone ~3% where the choice wobbled chronically):

- **`handoffSetting`** ← parallel text nouls `handoff_curb_fcfs` / `handoff_porch_held` / `handoff_driveway_garage` / `handoff_inside_entry` / `handoff_public_meetup` ("is this pickup term stated?"). Composition: argmax noul ≥0.5 wins; all low → facet absent (honest silence, never a confident guess).
- **Self-serve detection** — `curb_fcfs` ("first-come-first-served, no coordination") is the self-serve case: it needs no claim, no message thread, no pickup window — just the address. Two corroborating producers: the `handoff_curb_fcfs` text noul **and** the `item_outdoors` image noul (item visibly sitting on curb/sidewalk/lawn/driveway). Photo curb evidence + silent/absent coordination terms → `curb_fcfs` with photo corroboration; text-stated FCFS alone also suffices.
- **`environmentExposure`** ← parallel text nouls `env_pets_evident` / `env_smoke_or_odor` / `env_outdoor_damp_stored` / `env_clean_stated` (stated positives beat silence — an explicit "smoke-free home" is evidence, absence of mention is not).
- **`photo_quality`** (image score: poor/legible/clear) rides alongside as the trust weight on photo-derived facets — a `curb_fcfs` inferred from a `photo_quality: poor` image is weaker evidence than one from a clear shot.

Facets land as catalog attrs `handoffSetting` / `environmentExposure` (camelCase contract keys) — promoted into `CatalogProjectionAttributes` 2026-12-12, so `verdictFacets` → `projection.attrs` → `listings.attrs` (GIN) is the live write path, and `fulfillmentPhysicalsFromAttrs` enum-validates and forwards them into `listingPhysicals`. They do **not** belong in `tasteSpine` draft vocabulary (they were misfiled there historically as `handoff_setting`/`environment_exposure`); nothing about a porch pickup is a matter of taste.

### How Each Consumer Calls `FulfillmentPort`
- **Taste / Match Engine (Mode A proactive alerts):** Calls `estimateBestPlan(req)` (`<1ms`, `$0`). Computes `EffectiveFriction = f(bestPlan.userEffortScore, bestPlan.totalFeeCents)` and respects `bestPlan.feasible`.
- **Hoardr Agent Harness (Mode B `/chat` + MCP):** Calls `listPlans(req)` when a user asks *"I love #1 — how could I actually get it to my apartment and set up?"* so the agent can compare self-pickup vs. giver delivery vs. future local van/handyman options.
- **Transactions / Exchange Room:** Executes the user's selected `FulfillmentPlan` as 1 or more legs under one `claims.settlement_id`.

---

## 3. The 7 Friction Buckets → Addressable Service Categories

Every reason a human hesitates to bend over maps cleanly to a friction bucket — and every bucket maps to a future paid or bartered service leg that can flip a **PASS** into a **CLAIM**:

| Friction Bucket | Why a recipient passes today | Future Service Leg | Listing Metadata Join Key |
|---|---|---|---|
| **1. Transport & Loading** | Too big, heavy, fragile, upstairs, or bad parking for car/solo carry | Local hauling, van delivery, 2-person city move, disassembly | `sizeClass`, `weightClass`, `dimensionsCm`, `carryCrew`, `stairs`, `disassembles`, `fragility`, `loadingAccess`, distance |
| **2. Sanitization & Allergens** | Needs steam extraction, dry laundry, or ozone before coming indoors | Upholstery steam clean, dry cleaning / laundry, allergen/ozone deep clean | `cleanability`, `environmentExposure`, `material`, `surfaceFinish`, `sizeClass` |
| **3. Renovation & Repair** | Water rings, torn fabric, wobbly leg, or dead motor/electronics | **At-home handyman** (on-site touch-up, glue/tighten, hardware swap, lamp rewire), wood refinisher, upholsterer, appliance/electronics repair, bike mechanic | `renovationEffort`, `completeness`, `material`, `itemType`, `visualSummary` |
| **4. Setup & Hidden Cost** | Disassembled flatpack, wall-mounting, hardwired/plumbed install, or missing part/consumable | **At-home handyman** (in-home assembly, wall mounting, fixture install, or bundled *"Van Pickup + In-Home Setup"*), licensed trade, paid complement pairings (`VISION.md` #3) | `setupAndHiddenCost`, `disassembles`, `dimensionsCm`, `itemType` |
| **5. Coordination & Safety** | Empty-sidewalk curb race, narrow pickup window, or entering a stranger's apartment solo | Instant local curb runner (grabs FCFS items blocks away), verified proxy pickup | `handoffSetting`, `mustGoByAt`, `scarcityClass`, source verification |
| **6. Bundle / Disposal Burden** | *"Must take entire lot"* or high white-elephant disposal trap (`exitDifficulty`) | Junk haul-away / donation drop-off, multi-user pile split, guaranteed re-gift relay | `takeAllRequired`, `exitDifficulty`, `quantityShape` |
| **7. Spec / Space Fit** | Uncertain doorway, wall, or frame-size fit | Saved room/doorway/body dimensions, in-home measure / digital-twin fitting | `fitCriticality`, `dimensionsCm` |

### Why **At-Home Handyman** Is the Natural First Service Wedge (Post-MVP)
One local generalist with a van and basic tools clears **three buckets in one trip** (Transport + In-Home Assembly/Mounting + Light Repair/Touch-up) — turning *"Free $800 walnut credenza in someone's 2nd-floor living room"* into *"$140 delivered, carried up, drawers tuned, and leveled in your bedroom."*

Most future `serviceNeeds[]` tags (`hauling_delivery`, `handyman_assembly`, `handyman_mount_install`, `handyman_onsite_repair`, `deep_clean_upholstery`, `dry_clean_laundry`, `wood_refinish`, `reupholstery`, `electronics_appliance_repair`, `bike_tuneup`, `curb_runner`, `junk_haul_away`) are **deterministically derivable** from the Closed Spine above — no premature service schema is needed in MVP.

---

## 4. User-to-User Exchange Details, Privacy & Anti-Scam Rules

Builds directly on existing `contact_threads` and `contact_messages` (`packages/contracts/src/domains/transactions.ts`):

1. **Negotiation (`proposal` / `counter` / `accept`):**
   - Extend typed turns additively with `fulfillmentOptionId`, `mode`, and `priceCents` (optional delivery/service fee).
   - Claimant picks a giver option + window or counters (*"Can you put it on the porch instead of inside?"* / *"Would you deliver to Mission for $75?"*); giver accepts to lock terms.
2. **Direction-Aware Progressive PII Disclosure (`pickup_details` / `delivery_details`):**
   - Exact street address, unit/buzzer, and phone NEVER live on the public listing and NEVER serialize before `RESERVED` + mutual acceptance (and archive on `FULFILLED | RELEASED`).
   - **Pickup modes (`curb_fcfs`, `porch_held`, `driveway_or_garage`, `inside_home`):** **Giver** writes `pickup_details` (exact address, porch spot, buzzer/stairs instructions; optional *"it's outside now"* photo before claimant heads over).
   - **Delivery mode (`giver_delivery`):** **Direction flips** — the **claimant** writes `delivery_details` (drop-off address, curbside vs. lobby instructions), under the same participant-only post-accept gate.
3. **Hard Anti-Scam Guardrail — Fake Delivery Fee Protection:**
   - *"Item is free, just Zelle/Venmo me $100 upfront for gas/delivery"* is the #1 free-stuff scam online.
   - **Judge invariant:** Any post demanding upfront off-platform payment/deposit before seeing the item stays a hard scam signal.
   - **Free MVP rule (`commerceSpendCapCents = 0`):** Any `feeCents > 0` giver-delivery option carries `paymentRule: "pay_at_handoff_warning"` — never auto-committed by agents, always human-confirmed, with an explicit *"Pay only in person at drop-off; never wire/Zelle upfront"* banner.
   - **Post-MVP rule (Stripe escrow via `claims.settlement_id`):** Paid delivery and third-party service fees authorize on `accept` and capture **only on two-sided `handoff_confirm`**, killing the fake-delivery scam structurally.

---

## 5. Phased Rollout

- **MVP (Plan 18):** Pure deterministic `SelfAndGiverFulfillmentEngine` implementing `FulfillmentPort` (~50 lines, `<1ms`, `$0`): evaluates self-pickup effort + sanitization/work floors + optional giver delivery offer.
- **V1 (First-Party Exchange Options):** 1-tap giver fulfillment chips on first-party posting (*Curb / Porch / Garage / Inside* + optional *"I can deliver for $___"*), plus `fulfillmentOptionId` on `proposal`/`counter`/`accept` and direction-aware `delivery_details`.
- **V2 (Third-Party Services & Multi-Leg Settlements):** Local service provider listings (van haulers, **at-home handymen**, upholstery/dry cleaners, repairers), quoting inside `FulfillmentPort.listPlans`, and multi-leg Stripe escrow over `claims.settlement_id`.
