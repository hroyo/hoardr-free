import { z } from "zod";

export const CatalogCanonicalCategorySchema = z.enum([
  "furniture.seating",
  "furniture.sleeping",
  "furniture.storage",
  "furniture.surface",
  "appliance",
  "electronics",
  "baby_kids",
  "outdoor",
  "home_goods",
  "materials",
  "miscellaneous"
]);
export type CatalogCanonicalCategory = z.infer<typeof CatalogCanonicalCategorySchema>;

export const CatalogSubcategorySchema = z.enum([
  "sofa",
  "chair",
  "sectional",
  "recliner",
  "stool",
  "bench",
  "bed_frame",
  "mattress",
  "crib",
  "futon",
  "dresser",
  "bookshelf",
  "wardrobe",
  "cabinet",
  "shelving",
  "desk",
  "dining_table",
  "coffee_table",
  "nightstand",
  "side_table",
  "console_table",
  "kitchen",
  "laundry",
  "climate",
  "computer",
  "display",
  "audio",
  "camera",
  "gear",
  "toys",
  "clothing_lot",
  "bike",
  "garden",
  "sports",
  "patio",
  "tools",
  "decor",
  "kitchenware",
  "bedding",
  "lamp",
  "rug",
  "moving_boxes",
  "lumber",
  "soil",
  "scrap",
  "fixtures",
  "other"
]);
export type CatalogSubcategory = z.infer<typeof CatalogSubcategorySchema>;

export const CatalogItemTypeSchema = z.enum([
  "furniture.seating.sofa",
  "furniture.seating.chair",
  "furniture.seating.sectional",
  "furniture.seating.recliner",
  "furniture.seating.stool",
  "furniture.seating.bench",
  "furniture.sleeping.bed_frame",
  "furniture.sleeping.mattress",
  "furniture.sleeping.crib",
  "furniture.sleeping.futon",
  "furniture.storage.dresser",
  "furniture.storage.bookshelf",
  "furniture.storage.wardrobe",
  "furniture.storage.cabinet",
  "furniture.storage.shelving",
  "furniture.surface.desk",
  "furniture.surface.dining_table",
  "furniture.surface.coffee_table",
  "furniture.surface.nightstand",
  "furniture.surface.side_table",
  "furniture.surface.console_table",
  "appliance.kitchen",
  "appliance.laundry",
  "appliance.climate",
  "appliance.other",
  "electronics.computer",
  "electronics.display",
  "electronics.audio",
  "electronics.camera",
  "electronics.other",
  "baby_kids.gear",
  "baby_kids.toys",
  "baby_kids.clothing_lot",
  "outdoor.bike",
  "outdoor.garden",
  "outdoor.sports",
  "outdoor.patio",
  "outdoor.tools",
  "home_goods.decor",
  "home_goods.kitchenware",
  "home_goods.bedding",
  "home_goods.lamp",
  "home_goods.rug",
  "materials.moving_boxes",
  "materials.lumber",
  "materials.soil",
  "materials.scrap",
  "materials.fixtures",
  "miscellaneous"
]);
export type CatalogItemType = z.infer<typeof CatalogItemTypeSchema>;

export const CatalogTaxonomy = {
  "furniture.seating": ["sofa", "chair", "sectional", "recliner", "stool", "bench"],
  "furniture.sleeping": ["bed_frame", "mattress", "crib", "futon"],
  "furniture.storage": ["dresser", "bookshelf", "wardrobe", "cabinet", "shelving"],
  "furniture.surface": ["desk", "dining_table", "coffee_table", "nightstand", "side_table", "console_table"],
  appliance: ["kitchen", "laundry", "climate", "other"],
  electronics: ["computer", "display", "audio", "camera", "other"],
  baby_kids: ["gear", "toys", "clothing_lot"],
  outdoor: ["bike", "garden", "sports", "patio", "tools"],
  home_goods: ["decor", "kitchenware", "bedding", "lamp", "rug"],
  materials: ["moving_boxes", "lumber", "soil", "scrap", "fixtures"],
  miscellaneous: []
} as const satisfies Record<CatalogCanonicalCategory, readonly CatalogSubcategory[]>;

export type CatalogClassification = {
  canonicalCategory: CatalogCanonicalCategory;
  subcategory?: CatalogSubcategory;
};

export function classifyCatalogItemType(itemType: CatalogItemType): CatalogClassification {
  if (itemType === "miscellaneous") return { canonicalCategory: "miscellaneous" };
  const separator = itemType.lastIndexOf(".");
  return {
    canonicalCategory: itemType.slice(0, separator) as CatalogCanonicalCategory,
    subcategory: itemType.slice(separator + 1) as CatalogSubcategory
  };
}

export const CatalogSizeClassSchema = z.enum([
  "hand_carry",
  "car_fit",
  "truck_required",
  "unknown"
]);
export type CatalogSizeClass = z.infer<typeof CatalogSizeClassSchema>;

export const CatalogDimensionsCmSchema = z.strictObject({
  widthCm: z.number().positive().max(1_000).optional(),
  depthCm: z.number().positive().max(1_000).optional(),
  heightCm: z.number().positive().max(1_000).optional()
});
export type CatalogDimensionsCm = z.infer<typeof CatalogDimensionsCmSchema>;

export const CatalogMaterialSchema = z.enum([
  "solid_wood",
  "veneer_laminate",
  "particle_board",
  "metal",
  "plastic",
  "fabric",
  "leather",
  "glass",
  "wicker_rattan",
  "mixed",
  "other",
  "unknown"
]);
export type CatalogMaterial = z.infer<typeof CatalogMaterialSchema>;

export const CatalogCompletenessSchema = z.enum([
  "complete",
  "missing_parts",
  "disassembled",
  "incomplete",
  "unknown"
]);
export type CatalogCompleteness = z.infer<typeof CatalogCompletenessSchema>;

export const CatalogQuantityShapeSchema = z.enum([
  "single_item",
  "pair",
  "set",
  "lot",
  "pile",
  "unknown"
]);
export type CatalogQuantityShape = z.infer<typeof CatalogQuantityShapeSchema>;

export const CatalogPhysicalExtractionSchema = z.strictObject({
  sizeClass: CatalogSizeClassSchema.describe("Best transport size class; use unknown rather than guessing."),
  dimensionsCm: CatalogDimensionsCmSchema.nullable().describe("Dimensions in centimeters when stated or directly inferable; null otherwise."),
  material: CatalogMaterialSchema,
  completeness: CatalogCompletenessSchema,
  quantityShape: CatalogQuantityShapeSchema.describe("Whether the post is one item, a pair/set, or a lot/pile.")
});
export type CatalogPhysicalExtraction = z.infer<typeof CatalogPhysicalExtractionSchema>;

export const CatalogPickupStyleSchema = z.enum([
  "curb_alert",
  "porch_pickup",
  "coordinated_pickup",
  "delivery_offered",
  "unknown"
]);
export type CatalogPickupStyle = z.infer<typeof CatalogPickupStyleSchema>;

export const CatalogUrgencySchema = z.enum([
  "flexible",
  "soon",
  "deadline",
  "unknown"
]);
export type CatalogUrgency = z.infer<typeof CatalogUrgencySchema>;

export const CatalogCarryCrewSchema = z.enum([
  "one_person",
  "two_person",
  "crew_or_movers",
  "unknown"
]);
export type CatalogCarryCrew = z.infer<typeof CatalogCarryCrewSchema>;

export const CatalogStairsSchema = z.enum([
  "none",
  "up",
  "down",
  "up_and_down",
  "elevator_available",
  "unknown"
]);
export type CatalogStairs = z.infer<typeof CatalogStairsSchema>;

export const CatalogWeightClassSchema = z.enum([
  "under_10kg_light",
  "10_25kg_medium",
  "25_60kg_heavy",
  "over_60kg_very_heavy",
  "unknown"
]);
export type CatalogWeightClass = z.infer<typeof CatalogWeightClassSchema>;

export const CatalogLogisticsExtractionSchema = z.strictObject({
  pickupStyle: CatalogPickupStyleSchema,
  urgency: CatalogUrgencySchema.describe("deadline only when the post states or clearly implies a must-go-by time."),
  mustGoByAt: z.iso.datetime().nullable().describe("Absolute pickup deadline only when it can be resolved unambiguously; null otherwise."),
  deadlineText: z.string().min(1).max(120).nullable().describe("Short source phrase for a deadline, such as 'must go by Sunday'; null when absent."),
  carryCrew: CatalogCarryCrewSchema,
  stairs: CatalogStairsSchema,
  weightClass: CatalogWeightClassSchema
});
export type CatalogLogisticsExtraction = z.infer<typeof CatalogLogisticsExtractionSchema>;

export const CatalogEraStyleSchema = z.enum([
  "mid_century",
  "antique",
  "vintage",
  "modern",
  "contemporary",
  "other",
  "unknown"
]);
export type CatalogEraStyle = z.infer<typeof CatalogEraStyleSchema>;

export const CatalogProvenanceExtractionSchema = z.strictObject({
  brand: z.string().min(1).max(80).nullable().describe("Normalized brand or maker when evidenced; null when absent or uncertain."),
  eraStyle: CatalogEraStyleSchema,
  originalPriceCents: z.number().int().nonnegative().max(100_000_000).nullable().describe("Original retail price only when explicitly stated or directly evidenced; null otherwise.")
});
export type CatalogProvenanceExtraction = z.infer<typeof CatalogProvenanceExtractionSchema>;

/** Everyday friction dims (TASTE_MATCH_ENGINE §3 Layer A) — the user's
 * "how much work is this" filter. `unknown` is the honest unmeasured state,
 * not an ordinal level. */
export const CatalogCleanabilitySchema = z.enum([
  "hard_to_sanitize",
  "spot_or_steam_clean",
  "machine_washable",
  "wipe_or_dishwasher",
  "unknown"
]);
export type CatalogCleanability = z.infer<typeof CatalogCleanabilitySchema>;

export const CatalogRenovationEffortSchema = z.enum([
  "zero_work",
  "light_prep",
  "cosmetic_refresh",
  "functional_repair",
  "heavy_restoration_or_salvage",
  "unknown"
]);
export type CatalogRenovationEffort = z.infer<typeof CatalogRenovationEffortSchema>;

export const CatalogEnvironmentExposureSchema = z.enum([
  "pet_smoke_free_stated",
  "pets_present",
  "smoke_or_odor",
  "outdoor_or_damp_stored",
  "unknown"
]);
export type CatalogEnvironmentExposure = z.infer<typeof CatalogEnvironmentExposureSchema>;

export const CatalogFrictionExtractionSchema = z.strictObject({
  cleanability: CatalogCleanabilitySchema.describe("How hard the item is to clean or sanitize before use; unknown rather than guessing."),
  renovationEffort: CatalogRenovationEffortSchema.describe("Work needed before the item is usable; unknown rather than guessing."),
  environmentExposure: CatalogEnvironmentExposureSchema.describe("Stated or implied exposure to pets, smoke, odor, or damp storage.")
});
export type CatalogFrictionExtraction = z.infer<typeof CatalogFrictionExtractionSchema>;

export const CatalogRiskExtractionSchema = z.strictObject({
  injectionAttempt: z.boolean(),
  scamSignals: z.array(z.string().max(120)).max(10),
  hazardSignals: z.array(z.string().max(120)).max(10),
  junkSignals: z.array(z.string().max(120)).max(10)
});
export type CatalogRiskExtraction = z.infer<typeof CatalogRiskExtractionSchema>;

export const CatalogExtractionSchema = z.strictObject({
  schemaVersion: z.literal(1),
  itemType: CatalogItemTypeSchema,
  physical: CatalogPhysicalExtractionSchema,
  logistics: CatalogLogisticsExtractionSchema,
  provenance: CatalogProvenanceExtractionSchema,
  friction: CatalogFrictionExtractionSchema,
  risk: CatalogRiskExtractionSchema
});
export type CatalogExtraction = z.infer<typeof CatalogExtractionSchema>;

export const CatalogProjectionAttributesSchema = z.strictObject({
  sizeClass: CatalogSizeClassSchema.optional(),
  dimensionsCm: CatalogDimensionsCmSchema.optional(),
  material: CatalogMaterialSchema.optional(),
  completeness: CatalogCompletenessSchema.optional(),
  quantityShape: CatalogQuantityShapeSchema.optional(),
  pickupStyle: CatalogPickupStyleSchema.optional(),
  urgency: CatalogUrgencySchema.optional(),
  mustGoByAt: z.iso.datetime().optional(),
  deadlineText: z.string().min(1).max(120).optional(),
  carryCrew: CatalogCarryCrewSchema.optional(),
  stairs: CatalogStairsSchema.optional(),
  weightClass: CatalogWeightClassSchema.optional(),
  brand: z.string().min(1).max(80).optional(),
  eraStyle: CatalogEraStyleSchema.optional(),
  originalPriceCents: z.number().int().nonnegative().max(100_000_000).optional(),
  cleanability: CatalogCleanabilitySchema.optional(),
  renovationEffort: CatalogRenovationEffortSchema.optional(),
  environmentExposure: CatalogEnvironmentExposureSchema.optional()
});
export type CatalogProjectionAttributes = z.infer<typeof CatalogProjectionAttributesSchema>;

export const CatalogScarcityClassSchema = z.enum([
  "scarce_fast_moving",
  "normal",
  "abundant_slow_moving",
  "unknown"
]);
export type CatalogScarcityClass = z.infer<typeof CatalogScarcityClassSchema>;

export const CatalogValueProjectionSchema = z.strictObject({
  logisticsEffortScore: z.number().min(0).max(1).optional().describe("0 means trivial pickup logistics; 1 means maximally difficult."),
  valueDensityScore: z.number().nonnegative().optional().describe("Estimated value divided by projector-owned logistics effort; higher is more worth pursuing."),
  scarcityClass: CatalogScarcityClassSchema.default("unknown"),
  freshnessHeatScore: z.number().min(0).max(1).optional().describe("0 is cold/stale; 1 is freshly posted and likely to disappear quickly.")
});
export type CatalogValueProjection = z.infer<typeof CatalogValueProjectionSchema>;

export const CatalogCompositionHooksSchema = z.strictObject({
  bundleAffinityKeys: z.array(z.string().min(1).max(80)).max(20).default([])
});
export type CatalogCompositionHooks = z.infer<typeof CatalogCompositionHooksSchema>;

export const CatalogProjectionSchema = z.strictObject({
  schemaVersion: z.literal(1),
  itemType: CatalogItemTypeSchema,
  canonicalCategory: CatalogCanonicalCategorySchema,
  subcategory: CatalogSubcategorySchema.optional(),
  attrs: CatalogProjectionAttributesSchema,
  value: CatalogValueProjectionSchema,
  composition: CatalogCompositionHooksSchema
}).superRefine((projection, ctx) => {
  const expected = classifyCatalogItemType(projection.itemType);
  if (projection.canonicalCategory !== expected.canonicalCategory) {
    ctx.addIssue({
      code: "custom",
      path: ["canonicalCategory"],
      message: "canonicalCategory must be derived from itemType"
    });
  }
  if (projection.subcategory !== expected.subcategory) {
    ctx.addIssue({
      code: "custom",
      path: ["subcategory"],
      message: "subcategory must be derived from itemType"
    });
  }
});
export type CatalogProjection = z.infer<typeof CatalogProjectionSchema>;
