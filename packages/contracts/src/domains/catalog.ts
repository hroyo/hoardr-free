import { z } from "zod";
import {
  DesireAestheticStyleSchema,
  DesireApartmentFootprintSchema,
  DesireAppealBreadthSchema,
  DesireBrandSourceSchema,
  DesireBrandTierSchema,
  DesireColorMoodSchema,
  DesireCraftTierSchema,
  DesireFixPayoffSchema,
  DesireLifeChapterSchema,
  DesireQualityFlagSchema,
  DesireRetailValueBandSchema,
  DesireRoomContextSchema,
  DesireScarcityFeelSchema,
  DesireSupplyModalitySchema
} from "./desire.js";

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
  "plants_garden",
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
  "houseplant",
  "outdoor_plant",
  "seeds_cuttings",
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
  "plants_garden.houseplant",
  "plants_garden.outdoor_plant",
  "plants_garden.seeds_cuttings",
  "plants_garden.other",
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
  plants_garden: ["houseplant", "outdoor_plant", "seeds_cuttings", "other"],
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
  quantityShape: CatalogQuantityShapeSchema.describe("Whether the post is one item, a pair/set, or a lot/pile.")
});
export type CatalogPhysicalExtraction = z.infer<typeof CatalogPhysicalExtractionSchema>;

export const CatalogCarryCrewSchema = z.enum([
  "one_person",
  "two_person",
  "crew_or_movers",
  "unknown"
]);
export type CatalogCarryCrew = z.infer<typeof CatalogCarryCrewSchema>;

export const CatalogWeightClassSchema = z.enum([
  "under_10kg_light",
  "10_25kg_medium",
  "25_60kg_heavy",
  "over_60kg_very_heavy",
  "unknown"
]);
export type CatalogWeightClass = z.infer<typeof CatalogWeightClassSchema>;

export const CatalogLogisticsExtractionSchema = z.strictObject({
  carryCrew: CatalogCarryCrewSchema,
  weightClass: CatalogWeightClassSchema
});
export type CatalogLogisticsExtraction = z.infer<typeof CatalogLogisticsExtractionSchema>;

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

/** Stated functional status — composed from the works/broken/partial
 * stated-fact nouls (JEV audit §5 Test A). `not_specified` is a fact about
 * the LISTING (the ad never says), not a measurement failure. */
export const CatalogFunctionalStatusSchema = z.enum([
  "working", "partial", "not_working", "not_specified"
]);
export type CatalogFunctionalStatus = z.infer<typeof CatalogFunctionalStatusSchema>;

/** Visible surface-restoration axis (JEV audit §5 Test A) — the cosmetic
 * half of what `renovationEffort` conflated. */
export const CatalogCosmeticEffortSchema = z.enum([
  "none", "light", "moderate", "heavy", "salvage", "unknown"
]);
export type CatalogCosmeticEffort = z.infer<typeof CatalogCosmeticEffortSchema>;

export const CatalogFrictionExtractionSchema = z.strictObject({
  cleanability: CatalogCleanabilitySchema.describe("How hard the item is to clean or sanitize before use; unknown rather than guessing."),
  cosmeticEffort: CatalogCosmeticEffortSchema.optional().describe("Visible surface work to look presentable (clean→reupholster); orthogonal to function — a chair can play fine and look destroyed."),
  renovationEffort: CatalogRenovationEffortSchema.describe("Work needed before the item is usable; unknown rather than guessing.")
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
  friction: CatalogFrictionExtractionSchema,
  risk: CatalogRiskExtractionSchema
});
export type CatalogExtraction = z.infer<typeof CatalogExtractionSchema>;

/** Fulfillment facets (FULFILLMENT_ENGINE §2 producer questions) — composed
 * from the JEV stated-fact nouls, promoted from structuredAttributesJson
 * draft vocabulary into attrs. `unknown` stays in the enums for
 * consumer-side pick() compatibility; producers emit real values only. */
export const CatalogHandoffSettingSchema = z.enum([
  "curb_fcfs",
  "porch_held_contactless",
  "driveway_or_garage",
  "inside_home_entry",
  "public_meetup",
  "unknown"
]);
export type CatalogHandoffSetting = z.infer<typeof CatalogHandoffSettingSchema>;

export const CatalogEnvironmentExposureSchema = z.enum([
  "pet_smoke_free_stated",
  "pets_present",
  "smoke_or_odor",
  "outdoor_or_damp_stored",
  "unknown"
]);
export type CatalogEnvironmentExposure = z.infer<typeof CatalogEnvironmentExposureSchema>;

/** Room/context the item most naturally belongs in (JEV Tier-B promotion —
 * measured at 13.6% flag rate / 0.83 confidence across the live corpus). */
export const CatalogRoomContextSchema = z.enum([
  "living_room", "dining", "bedroom", "home_office", "kitchen_coffee",
  "entryway", "nursery_kids", "patio_garden", "garage_workshop", "hobby_creative"
]);
export type CatalogRoomContext = z.infer<typeof CatalogRoomContextSchema>;

/** Breakability class for pickup/transport prep (JEV Tier-B promotion). */
export const CatalogFragilitySchema = z.enum([
  "rugged", "standard", "fragile_glass_ceramic"
]);
export type CatalogFragility = z.infer<typeof CatalogFragilitySchema>;

/** Setup work or hidden cost the item carries after pickup (JEV Tier-B
 * promotion — plug-and-play vs assembly/mounting/hardwired/missing part). */
export const CatalogSetupHiddenCostSchema = z.enum([
  "plug_and_play", "heavy_assembly", "wall_mount_or_drill", "hardwired_or_plumbed", "needs_part_or_consumable"
]);
export type CatalogSetupHiddenCost = z.infer<typeof CatalogSetupHiddenCostSchema>;

/** Photo legibility score — doubles as the image-channel trust weight and
 * the "poor photos" presentation signal. */
export const CatalogPhotoQualitySchema = z.enum(["poor", "legible", "clear"]);
export type CatalogPhotoQuality = z.infer<typeof CatalogPhotoQualitySchema>;

/** Named listing blind spots composed from measured silence + channel
 * divergence (JEV audit §6) — facts only the giver or more evidence can
 * fill. Drives the dig-deeper affordance. */
export const CatalogInfoGapSchema = z.enum([
  "function_unstated",
  "lot_contents_unstated",
  "condition_undersold",
  "image_text_conflict",
  "evidence_thin"
]);
export type CatalogInfoGap = z.infer<typeof CatalogInfoGapSchema>;

export const CatalogProjectionAttributesSchema = z.strictObject({
  sizeClass: CatalogSizeClassSchema.optional(),
  dimensionsCm: CatalogDimensionsCmSchema.optional(),
  material: CatalogMaterialSchema.optional(),
  quantityShape: CatalogQuantityShapeSchema.optional(),
  carryCrew: CatalogCarryCrewSchema.optional(),
  weightClass: CatalogWeightClassSchema.optional(),
  cleanability: CatalogCleanabilitySchema.optional(),
  renovationEffort: CatalogRenovationEffortSchema.optional(),
  cosmeticEffort: CatalogCosmeticEffortSchema.optional(),
  // Fulfillment facets (JEV audit §8) — composed noul output, not choice picks.
  handoffSetting: CatalogHandoffSettingSchema.optional(),
  environmentExposure: CatalogEnvironmentExposureSchema.optional(),
  itemOutdoors: z.boolean().optional().describe("Item photographed outdoors — curb/driveway/porch. Corroborates curb_fcfs and outdoor exposure."),
  /** Stated function — the ad's own claim; not_specified = the ad never says. */
  functionalStatus: CatalogFunctionalStatusSchema.optional(),
  /** Item's function depends on moving/powered parts that can fail invisibly — where not_specified functionalStatus is a real pickup risk. */
  mechanicalOrPowered: z.boolean().optional(),
  /** Photos read meaningfully worse than the text condition — seller undersold the wear. */
  wearUndisclosed: z.boolean().optional(),
  /** Runner-up canonical categories from the kind distribution (P ≥ 0.2) — retrieval mass the argmax would discard. */
  secondaryKinds: z.array(z.string()).optional(),
  /** Named blind spots in the listing's evidence — what the ad doesn't say. */
  infoGaps: z.array(CatalogInfoGapSchema).optional(),
  /** Posting is a curb-side free-for-all pile (JEV curb_alert mode) — announcement surface, not a claimable listing. */
  curbAlert: z.boolean().optional(),
  // Audience facets — who the item is FOR. A searchable facet any user can
  // filter on (caregiver, gift-buyer, pro picker), NOT a match to the
  // searcher's demographics. Flat booleans for GIN counting; absent = general.
  audienceInfantChild: z.boolean().optional(),
  audienceCollector: z.boolean().optional(),
  audienceProfessional: z.boolean().optional(),
  audienceSenior: z.boolean().optional(),
  audienceTeen: z.boolean().optional(),
  audiencePet: z.boolean().optional(),
  // Presentation facets — pure UI signals.
  photoQuality: CatalogPhotoQualitySchema.optional(),
  giftPitched: z.boolean().optional(),
  // Tier-B JEV promotions (SERENDIPITY_DESIRE_PIPELINE_PLAN_V2 §2) — measured
  // facts that validated on the live corpus at low flag rates, promoted from
  // verdicts.structuredAttributesJson.tasteSpine into GIN-countable attrs.
  /** Room/context the item most naturally belongs in. */
  roomContext: CatalogRoomContextSchema.optional(),
  /** Runner-up room contexts from the choice distribution (P ≥ 0.2) — retrieval mass the argmax would discard. */
  secondaryRoomContexts: z.array(CatalogRoomContextSchema).optional(),
  /** Setup work or hidden cost the item carries after pickup. */
  setupHiddenCost: CatalogSetupHiddenCostSchema.optional(),
  /** Taker must take the entire lot/pile — the poster will not separate. */
  takeAllRequired: z.boolean().optional(),
  /** Breakability class for pickup/transport prep. */
  fragility: CatalogFragilitySchema.optional(),
  /** Listing explicitly states the item is already disassembled, comes apart, or folds flat (stated-fact noul — never inferred from photos). */
  disassemblesStated: z.boolean().optional(),
  /** Listing states an explicit near-term deadline — must go today, by 5pm, moving tomorrow (stated-fact noul). Drives the urgency/curb-radar surfaces. */
  deadlineUrgent: z.boolean().optional(),
  // ---- Tier-1.5 desire mirror (SERENDIPITY v2 §3) — the countable subset of
  // `listings.desire_profile` mirrored here for GIN filtering and Taste
  // Ledger counting. Written by the desire sweep, never by the judge
  // projection; the desire_profile column is the source of truth.
  supplyModality: DesireSupplyModalitySchema.optional(),
  craftTier: DesireCraftTierSchema.optional(),
  brand: z.string().max(80).optional(),
  brandSource: DesireBrandSourceSchema.optional(),
  brandTier: DesireBrandTierSchema.optional(),
  retailValueBand: DesireRetailValueBandSchema.optional(),
  dealShock: z.number().int().min(0).max(3).optional(),
  fixPayoff: DesireFixPayoffSchema.optional(),
  aestheticStyles: z.array(DesireAestheticStyleSchema).max(2).optional(),
  colorMood: DesireColorMoodSchema.optional(),
  visualAppeal: z.number().int().min(0).max(3).optional(),
  scrollStopper: z.number().int().min(0).max(3).optional(),
  scarcityFeel: DesireScarcityFeelSchema.optional(),
  appealBreadth: DesireAppealBreadthSchema.optional(),
  roomContexts: z.array(DesireRoomContextSchema).max(3).optional(),
  lifeChapters: z.array(DesireLifeChapterSchema).max(3).optional(),
  apartmentFootprint: DesireApartmentFootprintSchema.optional(),
  vibeTags: z.array(z.string().max(40)).max(5).optional(),
  qualityFlags: z.array(DesireQualityFlagSchema).max(2).optional(),
  heroPhotoIndex: z.number().int().min(0).max(3).optional()
});
export type CatalogProjectionAttributes = z.infer<typeof CatalogProjectionAttributesSchema>;

export const CatalogValueProjectionSchema = z.strictObject({
  logisticsEffortScore: z.number().min(0).max(1).optional().describe("0 means trivial pickup logistics; 1 means maximally difficult."),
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
