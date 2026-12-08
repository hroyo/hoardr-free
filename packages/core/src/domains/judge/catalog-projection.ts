import {
  CatalogExtractionSchema,
  CatalogProjectionSchema,
  classifyCatalogItemType,
  type CatalogExtraction,
  type CatalogItemType,
  type CatalogProjection,
  type CatalogProjectionAttributes,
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
    ...(present(extraction.physical.quantityShape, "unknown") ? { quantityShape: extraction.physical.quantityShape } : {}),
    ...(present(extraction.logistics.carryCrew, "unknown") ? { carryCrew: extraction.logistics.carryCrew } : {}),
    ...(present(extraction.logistics.weightClass, "unknown") ? { weightClass: extraction.logistics.weightClass } : {}),
    ...(extraction.provenance.brand ? { brand: extraction.provenance.brand } : {}),
    ...(present(extraction.friction.cleanability, "unknown") ? { cleanability: extraction.friction.cleanability } : {}),
    ...(present(extraction.friction.renovationEffort, "unknown") ? { renovationEffort: extraction.friction.renovationEffort } : {})
  };
}

function logisticsEffortScore(extraction: CatalogExtraction): number | undefined {
  const evidenced = extraction.physical.sizeClass !== "unknown" || extraction.logistics.carryCrew !== "unknown";
  if (!evidenced) return undefined;
  const size = { hand_carry: 0.1, car_fit: 0.25, truck_required: 0.65, unknown: 0.4 }[extraction.physical.sizeClass];
  const crew = { one_person: 0, two_person: 0.15, crew_or_movers: 0.3, unknown: 0 }[extraction.logistics.carryCrew];
  return clamp(size + crew, 0, 1);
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
  return projectCatalogExtraction({ extraction: parsed.data, listing: input.listing, ...(input.now ? { now: input.now } : {}) });
}
