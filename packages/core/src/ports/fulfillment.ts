/**
 * FulfillmentPort — the contract boundary between the Taste Engine (desire)
 * and the Fulfillment Engine (friction & delivery). `domains/demand` calls
 * this port; `domains/transactions` internals stay invisible per
 * ARCHITECTURE.md domain rules. Post-MVP, third-party van haulers, handymen,
 * and cleaners plug in behind the identical interface.
 *
 * MVP implementation: `createSelfAndGiverFulfillmentPort()` — pure
 * deterministic evaluation of self-pickup friction + sanitization/work
 * floors + optional giver delivery offers. No network, no model, <1ms.
 *
 * Gate doctrine: feasibility blockers fire only on *explicitly declared*
 * user physics — a user who never set a vehicle or stairs tolerance is
 * never gated. `unknown` listing facets never block either.
 */

export type FulfillmentRequest = {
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
    feeCents: number;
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
    maxServiceBuyoutCents?: number;
  };
};

export type FulfillmentLeg = {
  kind: "self_pickup" | "giver_delivery" | "third_party_haul" | "handyman" | "cleaning" | "repair" | "curb_runner" | "junk_haul";
  providerActorId?: string;
  mode: string;
  feeCents: number;
  paymentRule: "free" | "pay_at_handoff_warning" | "hoardr_escrow";
};

export type FulfillmentPlan = {
  id: string;
  legs: FulfillmentLeg[];
  feasible: boolean;
  blockers: string[];
  userEffortScore: number;
  totalFeeCents: number;
  summary: string;
};

export interface FulfillmentPort {
  estimateBestPlan(req: FulfillmentRequest): FulfillmentPlan;
  listPlans(req: FulfillmentRequest): FulfillmentPlan[];
}

const SIZE_RANK = { hand_carry: 1, car_fit: 2, truck_required: 3 } as const;
const VEHICLE_CAPACITY = { walk: 1, bike: 1, compact_car: 2, suv: 3, truck: 3 } as const;
const LISTING_CREW_RANK = { one_person: 1, two_person: 2, crew_or_movers: 3 } as const;
const USER_CREW_RANK = { solo: 1, partner: 2, helpers: 3 } as const;
const CLEAN_RANK = { hard_to_sanitize: 0, spot_or_steam_clean: 1, machine_washable: 2, wipe_or_dishwasher: 3 } as const;
const USER_CLEAN_FLOOR = { any: 0, spot_or_steam_clean: 1, machine_washable: 2, wipe_or_dishwasher: 3 } as const;
const WORK_RANK = { zero_work: 0, light_prep: 1, cosmetic_refresh: 2, functional_repair: 3, heavy_restoration_or_salvage: 4 } as const;
const USER_WORK_MAX = { zero_work: 0, light_prep: 1, cosmetic_refresh: 2, functional_repair: 3, any: 4 } as const;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function km(distanceMeters: number | null | undefined): number | null {
  return typeof distanceMeters === "number" && Number.isFinite(distanceMeters) ? distanceMeters / 1000 : null;
}

function selfPickupPlan(req: FulfillmentRequest): FulfillmentPlan {
  const p = req.listingPhysicals;
  const user = req.userPhysics;
  const blockers: string[] = [];

  if (user.vehicle !== undefined && p.sizeClass !== undefined && p.sizeClass !== "unknown"
    && SIZE_RANK[p.sizeClass] > VEHICLE_CAPACITY[user.vehicle]) blockers.push("requires_larger_vehicle");
  if (user.carryCrew !== undefined && p.carryCrew !== undefined && p.carryCrew !== "unknown"
    && LISTING_CREW_RANK[p.carryCrew] > USER_CREW_RANK[user.carryCrew]) blockers.push("requires_carry_help");
  if (user.stairsTolerance === "none" && p.stairs !== undefined && ["up", "down", "up_and_down"].includes(p.stairs)) blockers.push("requires_stairs");
  if (user.minCleanability !== undefined && p.cleanability !== undefined && p.cleanability !== "unknown"
    && CLEAN_RANK[p.cleanability] < USER_CLEAN_FLOOR[user.minCleanability]) blockers.push("below_min_cleanability");
  if (user.maxRenovationEffort !== undefined && p.renovationEffort !== undefined && p.renovationEffort !== "unknown"
    && WORK_RANK[p.renovationEffort] > USER_WORK_MAX[user.maxRenovationEffort]) blockers.push("exceeds_renovation_tolerance");
  if (user.allowInsideHomeEntry === false && p.handoffSetting === "inside_home_entry") blockers.push("requires_inside_entry");

  const sizeEffort = p.sizeClass === "hand_carry" ? 0.08 : p.sizeClass === "car_fit" ? 0.25 : p.sizeClass === "truck_required" ? 0.5 : 0.15;
  const stairsEffort = p.stairs === "up_and_down" ? 0.18 : p.stairs === "up" ? 0.15 : p.stairs === "down" ? 0.08 : 0;
  const crewEffort = p.carryCrew === "crew_or_movers" ? 0.2 : p.carryCrew === "two_person" ? 0.1 : 0;
  const accessEffort = p.loadingAccess === "narrow_access" ? 0.08 : p.loadingAccess === "street_parking" ? 0.04 : 0;
  const fragilityEffort = p.fragility === "fragile_glass_ceramic" ? 0.05 : 0;
  const disassemblyEffort = p.disassembles === "no_rigid" ? 0.05 : 0;
  const entryEffort = p.handoffSetting === "inside_home_entry" ? 0.08 : 0;
  const distanceKm = km(req.distanceMeters);
  const distanceEffort = distanceKm === null ? 0.05 : Math.min(0.2, distanceKm / 30 * 0.2);
  const effort = clamp01(sizeEffort + stairsEffort + crewEffort + accessEffort + fragilityEffort + disassemblyEffort + entryEffort + distanceEffort);

  const distanceText = distanceKm === null ? "distance unknown" : `${distanceKm.toFixed(1)} km away`;
  const sizeText = p.sizeClass && p.sizeClass !== "unknown" ? p.sizeClass.replace(/_/g, " ") : "size unstated";
  return {
    id: "fpl_self_pickup",
    legs: [{ kind: "self_pickup", mode: p.handoffSetting ?? "unknown", feeCents: 0, paymentRule: "free" }],
    feasible: blockers.length === 0,
    blockers,
    userEffortScore: Math.round(effort * 100) / 100,
    totalFeeCents: 0,
    summary: `Self pickup (${sizeText}, ${distanceText}, $0)`
  };
}

function giverOfferPlans(req: FulfillmentRequest): FulfillmentPlan[] {
  const distanceKm = km(req.distanceMeters);
  return (req.giverOffers ?? []).map((offer) => {
    const blockers: string[] = [];
    if (offer.maxDeliveryKm !== undefined && distanceKm !== null && distanceKm > offer.maxDeliveryKm) blockers.push("beyond_delivery_range");
    const legs: FulfillmentLeg[] = [{
      kind: offer.mode === "giver_delivery" ? "giver_delivery" : "self_pickup",
      mode: offer.mode,
      feeCents: offer.feeCents,
      paymentRule: offer.feeCents > 0 ? "pay_at_handoff_warning" : "free"
    }];
    const feeDollars = (offer.feeCents / 100).toFixed(0);
    return {
      id: `fpl_offer_${offer.id}`,
      legs,
      feasible: blockers.length === 0,
      blockers,
      userEffortScore: offer.mode === "giver_delivery" ? 0.1 : 0.35,
      totalFeeCents: offer.feeCents,
      summary: offer.mode === "giver_delivery"
        ? `Giver delivery ($${feeDollars}${offer.maxDeliveryKm !== undefined ? `, ≤${offer.maxDeliveryKm} km` : ""})`
        : `Giver handoff ${offer.mode.replace(/_/g, " ")} ($${feeDollars})`
    };
  });
}

function rankPlans(plans: FulfillmentPlan[]): FulfillmentPlan[] {
  return [...plans].sort((left, right) =>
    Number(right.feasible) - Number(left.feasible)
    || left.userEffortScore - right.userEffortScore
    || left.totalFeeCents - right.totalFeeCents
  );
}

/** MVP deterministic engine: self-pickup + optional giver offers only. */
export function createSelfAndGiverFulfillmentPort(): FulfillmentPort {
  return {
    estimateBestPlan(req) {
      const ranked = rankPlans([selfPickupPlan(req), ...giverOfferPlans(req)]);
      return ranked[0] ?? selfPickupPlan(req);
    },
    listPlans(req) {
      return rankPlans([selfPickupPlan(req), ...giverOfferPlans(req)]);
    }
  };
}
