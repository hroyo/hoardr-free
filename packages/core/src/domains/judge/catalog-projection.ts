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
    ...(present(extraction.friction.cleanability, "unknown") ? { cleanability: extraction.friction.cleanability } : {}),
    ...(present(extraction.friction.renovationEffort, "unknown") ? { renovationEffort: extraction.friction.renovationEffort } : {}),
    ...(present(extraction.friction.cosmeticEffort ?? "unknown", "unknown") ? { cosmeticEffort: extraction.friction.cosmeticEffort } : {})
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
  /** Extra namespaced facets from the battery (fulfillment/audience/evidence/
   * presentation) — merged into attrs after the extraction-derived facets. */
  facets?: CatalogProjectionAttributes;
}): CatalogProjection {
  const now = input.now ?? new Date().toISOString();
  const classification = classifyCatalogItemType(input.extraction.itemType);
  const effort = logisticsEffortScore(input.extraction);
  const projection: CatalogProjection = {
    schemaVersion: 1,
    itemType: input.extraction.itemType,
    canonicalCategory: classification.canonicalCategory,
    ...(classification.subcategory ? { subcategory: classification.subcategory } : {}),
    attrs: { ...projectionAttributes(input.extraction), ...(input.facets ?? {}) },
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

/** Pull the namespaced battery facets (fulfillment/audience/evidence/
 * presentation) out of the free-form verdict JSON — CatalogProjectionSchema
 * validates the merged attrs downstream, so picks here are loose presence
 * checks, not re-validation. Audience lands as flat GIN-countable booleans.
 * Exported for review tooling that replays the same projection from live
 * merged answers (catalog-review anatomy worksheet). */
export function verdictFacets(json: Record<string, unknown>): CatalogProjectionAttributes {
  const object = (value: unknown): Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const fulfillment = object(json.fulfillment);
  const audience = object(json.audience);
  const evidence = object(json.evidence);
  const presentation = object(json.presentation);
  // Tier-B taste-spine promotions (SERENDIPITY v2 §2): room_context /
  // fragility / setup_hidden_cost / take_all_required still land in the
  // free-form tasteSpine record on the verdict; the projection graduates
  // them into first-class GIN-countable attrs here.
  const tasteSpine = object(json.tasteSpine);
  const spineString = (key: string): string | undefined =>
    typeof tasteSpine[key] === "string" ? tasteSpine[key] as string : undefined;
  return {
    ...(typeof fulfillment.handoffSetting === "string" ? { handoffSetting: fulfillment.handoffSetting as CatalogProjectionAttributes["handoffSetting"] } : {}),
    ...(typeof fulfillment.environmentExposure === "string" ? { environmentExposure: fulfillment.environmentExposure as CatalogProjectionAttributes["environmentExposure"] } : {}),
    ...(typeof fulfillment.itemOutdoors === "boolean" ? { itemOutdoors: fulfillment.itemOutdoors } : {}),
    ...(typeof fulfillment.functionalStatus === "string" ? { functionalStatus: fulfillment.functionalStatus as CatalogProjectionAttributes["functionalStatus"] } : {}),
    ...(typeof fulfillment.mechanicalOrPowered === "boolean" ? { mechanicalOrPowered: fulfillment.mechanicalOrPowered } : {}),
    ...(fulfillment.disassemblesStated === true ? { disassemblesStated: true } : {}),
    ...(fulfillment.deadlineUrgent === true ? { deadlineUrgent: true } : {}),
    ...(audience.infantChild === true ? { audienceInfantChild: true } : {}),
    ...(audience.collector === true ? { audienceCollector: true } : {}),
    ...(audience.professional === true ? { audienceProfessional: true } : {}),
    ...(audience.senior === true ? { audienceSenior: true } : {}),
    ...(audience.teen === true ? { audienceTeen: true } : {}),
    ...(audience.pet === true ? { audiencePet: true } : {}),
    ...(typeof evidence.photoQuality === "string" ? { photoQuality: evidence.photoQuality as CatalogProjectionAttributes["photoQuality"] } : {}),
    ...(evidence.wearUndisclosed === true ? { wearUndisclosed: true } : {}),
    ...(Array.isArray(evidence.secondaryKinds) && evidence.secondaryKinds.length > 0
      ? { secondaryKinds: (evidence.secondaryKinds as unknown[]).filter((k): k is string => typeof k === "string") }
      : {}),
    ...(Array.isArray(evidence.secondaryRoomContexts) && evidence.secondaryRoomContexts.length > 0
      ? { secondaryRoomContexts: (evidence.secondaryRoomContexts as unknown[]).filter((k): k is string => typeof k === "string") as CatalogProjectionAttributes["secondaryRoomContexts"] }
      : {}),
    ...(Array.isArray(evidence.infoGaps) && evidence.infoGaps.length > 0
      ? { infoGaps: (evidence.infoGaps as unknown[]).filter((k): k is string => typeof k === "string") as CatalogProjectionAttributes["infoGaps"] }
      : {}),
    ...(spineString("room_context") ? { roomContext: spineString("room_context") as CatalogProjectionAttributes["roomContext"] } : {}),
    ...(spineString("fragility") ? { fragility: spineString("fragility") as CatalogProjectionAttributes["fragility"] } : {}),
    ...(spineString("setup_hidden_cost") ? { setupHiddenCost: spineString("setup_hidden_cost") as CatalogProjectionAttributes["setupHiddenCost"] } : {}),
    ...(tasteSpine["take_all_required"] === "true" ? { takeAllRequired: true } : {}),
    ...(json.postingMode === "curb_alert" ? { curbAlert: true } : {}),
    ...(presentation.giftPitched === true ? { giftPitched: true } : {})
  };
}

export function catalogProjectionFromVerdict(input: {
  verdict: JudgeVerdictRecord;
  listing: Pick<Listing, "lastSeenAt" | "freshUntil">;
  now?: string;
}): CatalogProjection | undefined {
  const parsed = CatalogExtractionSchema.safeParse(input.verdict.structuredAttributesJson.catalogExtraction);
  if (!parsed.success) return undefined;
  return projectCatalogExtraction({
    extraction: parsed.data,
    listing: input.listing,
    ...(input.now ? { now: input.now } : {}),
    facets: verdictFacets(input.verdict.structuredAttributesJson)
  });
}
