import {
  CatalogExtractionSchema,
  CatalogProjectionSchema,
  classifyCatalogItemType,
  type CatalogExtraction,
  type CatalogItemType,
  type CatalogProjection,
  type CatalogProjectionAttributes,
  type CatalogScarcityClass,
  type Listing
} from "@hoardr/contracts";
import type { JudgeVerdictRecord } from "./service.js";

function present<T>(value: T, unknownValue: T): T | undefined {
  return value === unknownValue ? undefined : value;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function projectionAttributes(extraction: CatalogExtraction): CatalogProjectionAttributes {
  return {
    ...(present(extraction.physical.sizeClass, "unknown") ? { sizeClass: extraction.physical.sizeClass } : {}),
    ...(extraction.physical.dimensionsCm ? { dimensionsCm: extraction.physical.dimensionsCm } : {}),
    ...(present(extraction.physical.material, "unknown") ? { material: extraction.physical.material } : {}),
    ...(present(extraction.physical.completeness, "unknown") ? { completeness: extraction.physical.completeness } : {}),
    ...(present(extraction.physical.quantityShape, "unknown") ? { quantityShape: extraction.physical.quantityShape } : {}),
    ...(present(extraction.logistics.pickupStyle, "unknown") ? { pickupStyle: extraction.logistics.pickupStyle } : {}),
    ...(present(extraction.logistics.urgency, "unknown") ? { urgency: extraction.logistics.urgency } : {}),
    ...(extraction.logistics.mustGoByAt ? { mustGoByAt: extraction.logistics.mustGoByAt } : {}),
    ...(extraction.logistics.deadlineText ? { deadlineText: extraction.logistics.deadlineText } : {}),
    ...(present(extraction.logistics.carryCrew, "unknown") ? { carryCrew: extraction.logistics.carryCrew } : {}),
    ...(present(extraction.logistics.stairs, "unknown") ? { stairs: extraction.logistics.stairs } : {}),
    ...(present(extraction.logistics.weightClass, "unknown") ? { weightClass: extraction.logistics.weightClass } : {}),
    ...(extraction.provenance.brand ? { brand: extraction.provenance.brand } : {}),
    ...(present(extraction.provenance.eraStyle, "unknown") ? { eraStyle: extraction.provenance.eraStyle } : {}),
    ...(extraction.provenance.originalPriceCents !== null ? { originalPriceCents: extraction.provenance.originalPriceCents } : {}),
    ...(present(extraction.friction.cleanability, "unknown") ? { cleanability: extraction.friction.cleanability } : {}),
    ...(present(extraction.friction.renovationEffort, "unknown") ? { renovationEffort: extraction.friction.renovationEffort } : {}),
    ...(present(extraction.friction.environmentExposure, "unknown") ? { environmentExposure: extraction.friction.environmentExposure } : {})
  };
}

function logisticsEffortScore(extraction: CatalogExtraction): number | undefined {
  const evidenced = extraction.physical.sizeClass !== "unknown" || extraction.logistics.carryCrew !== "unknown" || extraction.logistics.stairs !== "unknown" || extraction.logistics.pickupStyle !== "unknown";
  if (!evidenced) return undefined;
  const size = { hand_carry: 0.1, car_fit: 0.25, truck_required: 0.65, unknown: 0.4 }[extraction.physical.sizeClass];
  const crew = { one_person: 0, two_person: 0.15, crew_or_movers: 0.3, unknown: 0 }[extraction.logistics.carryCrew];
  const stairs = { none: 0, up: 0.1, down: 0.1, up_and_down: 0.15, elevator_available: 0.02, unknown: 0 }[extraction.logistics.stairs];
  const pickup = { curb_alert: -0.05, porch_pickup: -0.03, coordinated_pickup: 0.05, delivery_offered: -0.1, unknown: 0 }[extraction.logistics.pickupStyle];
  return clamp(size + crew + stairs + pickup, 0, 1);
}

function scarcityClass(extraction: CatalogExtraction): CatalogScarcityClass {
  if (extraction.itemType === "outdoor.bike" || extraction.provenance.eraStyle === "mid_century") return "scarce_fast_moving";
  if (extraction.itemType === "materials.moving_boxes" || extraction.itemType === "materials.soil" || extraction.itemType === "materials.scrap") return "abundant_slow_moving";
  if (extraction.itemType === "miscellaneous") return "unknown";
  return "normal";
}

function freshnessHeatScore(listing: Pick<Listing, "lastSeenAt" | "freshUntil">, nowIso: string): number {
  const lastSeen = new Date(listing.lastSeenAt).getTime();
  const freshUntil = new Date(listing.freshUntil).getTime();
  const now = new Date(nowIso).getTime();
  const windowMs = freshUntil - lastSeen;
  if (!Number.isFinite(windowMs) || windowMs <= 0) return 0;
  return clamp((freshUntil - now) / windowMs, 0, 1);
}

const BUNDLE_AFFINITY: Partial<Record<CatalogItemType, string[]>> = {
  "furniture.sleeping.crib": ["nursery"],
  "baby_kids.gear": ["nursery"],
  "furniture.sleeping.bed_frame": ["bedroom"],
  "furniture.sleeping.mattress": ["bedroom"],
  "furniture.surface.desk": ["office"],
  "furniture.seating.chair": ["office", "dining"],
  "furniture.surface.dining_table": ["dining"],
  "materials.moving_boxes": ["moving"]
};

export function projectCatalogExtraction(input: {
  extraction: CatalogExtraction;
  listing: Pick<Listing, "lastSeenAt" | "freshUntil">;
  verdict: Pick<JudgeVerdictRecord, "fairValueHighCents">;
  now?: string;
}): CatalogProjection {
  const now = input.now ?? new Date().toISOString();
  const classification = classifyCatalogItemType(input.extraction.itemType);
  const effort = logisticsEffortScore(input.extraction);
  const projection: CatalogProjection = {
    schemaVersion: 1,
    itemType: input.extraction.itemType,
    canonicalCategory: classification.canonicalCategory,
    ...(classification.subcategory ? { subcategory: classification.subcategory } : {}),
    attrs: projectionAttributes(input.extraction),
    value: {
      ...(effort !== undefined ? { logisticsEffortScore: effort } : {}),
      ...(effort !== undefined ? { valueDensityScore: (input.verdict.fairValueHighCents / 100) / Math.max(effort, 0.1) } : {}),
      scarcityClass: scarcityClass(input.extraction),
      freshnessHeatScore: freshnessHeatScore(input.listing, now)
    },
    composition: {
      bundleAffinityKeys: BUNDLE_AFFINITY[input.extraction.itemType] ?? []
    }
  };
  const parsed = CatalogProjectionSchema.safeParse(projection);
  if (!parsed.success) throw new Error(`catalog projection invariant failed: ${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`);
  return parsed.data;
}

export function catalogProjectionFromVerdict(input: {
  verdict: JudgeVerdictRecord;
  listing: Pick<Listing, "lastSeenAt" | "freshUntil">;
  now?: string;
}): CatalogProjection | undefined {
  const parsed = CatalogExtractionSchema.safeParse(input.verdict.structuredAttributesJson.catalogExtraction);
  if (!parsed.success) return undefined;
  return projectCatalogExtraction({ extraction: parsed.data, listing: input.listing, verdict: input.verdict, ...(input.now ? { now: input.now } : {}) });
}
